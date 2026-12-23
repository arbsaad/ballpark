import { describe, expect, it } from "vitest";
import { draftModel, EdgarError, fetchCompany, resolveCik, type ClientOptions } from "../src/index";

type F = { start?: string; end: string; val: number; form: string; filed: string; accn: string };
const year = (end: string, val: number, filed: string, form = "10-K"): F => ({
  start: `${Number(end.slice(0, 4)) - (end.slice(5) < "02" ? 1 : 0)}-01-01`,
  end,
  val: val * 1e6,
  form,
  filed,
  accn: `0000000001-${filed.slice(2, 4)}-000001`,
});
const at = (end: string, val: number, filed: string, form = "10-K"): F => {
  const { start: _, ...f } = year(end, val, filed, form);
  return f;
};

const E24 = "2024-12-31";
const E25 = "2025-12-31";
/** A small filer with two annual reports and one later quarter. */
const base = (): Record<string, F[]> => ({
  NetIncomeLoss: [year(E24, 90, "2025-02-20"), year(E25, 100, "2026-02-20")],
  Revenues: [year(E24, 1000, "2025-02-20"), year(E25, 1100, "2026-02-20")],
  OperatingIncomeLoss: [year(E24, 150, "2025-02-20"), year(E25, 160, "2026-02-20")],
  DepreciationDepletionAndAmortization: [year(E24, 40, "2025-02-20"), year(E25, 44, "2026-02-20")],
  PaymentsToAcquirePropertyPlantAndEquipment: [year(E24, 50, "2025-02-20"), year(E25, 55, "2026-02-20")],
  Assets: [at(E25, 2000, "2026-02-20"), at("2026-03-31", 2100, "2026-05-01", "10-Q")],
  CashAndCashEquivalentsAtCarryingValue: [at(E25, 200, "2026-02-20"), at("2026-03-31", 210, "2026-05-01", "10-Q")],
  LongTermDebtNoncurrent: [at(E25, 500, "2026-02-20")],
  LongTermDebtCurrent: [at(E25, 25, "2026-02-20")],
});
const info = { name: "Test Co", tickers: ["TST"], sic: "3500", fiscalYearEnd: "1231" };
const draft = (tags: Record<string, F[]>, date = "2026-03-01", sub = info) =>
  draftModel(
    { cik: 1, entityName: "Test Co", facts: { "us-gaap": Object.fromEntries(Object.entries(tags).map(([t, f]) => [t, { units: { USD: f } }])) } },
    sub,
    date,
  );
const ok = (tags: Record<string, F[]>, date?: string) => {
  const r = draft(tags, date);
  if (!r.ok) throw new Error(r.message);
  return { model: r.draft.model as any, field: (p: string) => r.draft.fields.find((f) => f.path === p)! };
};

describe("draftModel", () => {
  it("fills what is filed, in millions, with the filing and tag as the source", () => {
    const { model } = ok(base());
    expect(model.historicals.map((h: any) => [h.year, h.revenue.value])).toEqual([[2024, 1000], [2025, 1100]]);
    expect(model.bridge.debt.value).toBe(525);
    expect(model.historicals[1].revenue.source).toBe("SEC EDGAR, Form 10-K filed 2026-02-20, accession 0000000001-26-000001 (Revenues)");
    expect(model.assumptions.taxRate.value).toBeNull();
  });

  it("ignores filings made after the valuation date", () => {
    expect(ok(base(), "2026-02-19").model.historicals.map((h: any) => h.year)).toEqual([2024]);
    expect(ok(base(), "2026-03-01").model.bridge.cash.value).toBe(200);
    expect(ok(base(), "2026-05-01").model.bridge.cash.value).toBe(210);
  });

  it("uses the latest restatement known on the date and notes the first figure", () => {
    const t = base();
    t.Revenues!.push(year(E24, 980, "2026-02-20"));
    expect(ok(t, "2026-02-19").model.historicals[0].revenue.value).toBe(1000);
    const later = ok(t).model.historicals[0].revenue;
    expect(later.value).toBe(980);
    expect(later.note).toContain("was 1000 when first filed on 2025-02-20");
  });

  it("reports a missing tag as missing, never as zero", () => {
    const { model, field } = ok(base());
    expect(model.bridge.minorityInterest.value).toBeNull();
    expect(field("bridge.minorityInterest").status).toBe("missing");
  });

  it("withholds a figure with an impossible sign instead of flipping it", () => {
    const t = base();
    t.DepreciationDepletionAndAmortization = [year(E25, -44, "2026-02-20")];
    const { model, field } = ok(t);
    expect(model.historicals[1].da.value).toBeNull();
    expect(field("historicals.2025.da").reasons[0]).toContain("cannot be negative");
  });

  it("does not add notes payable to the current portion they may already contain", () => {
    const t = base();
    t.ShortTermBankLoansAndNotesPayable = [at(E25, 27, "2026-02-20")];
    const { field } = ok(t);
    expect(field("bridge.debt")).toMatchObject({ value: 527, status: "review" });
  });

  it("counts short-term notes filed beside long-term debt, once, and flags them", () => {
    const { LongTermDebtNoncurrent: _, LongTermDebtCurrent: __, ...t } = base();
    const d = (val: number) => [at(E25, val, "2026-02-20")];
    const debt = { LongTermDebtAndCapitalLeaseObligations: d(500), LongTermDebtAndCapitalLeaseObligationsCurrent: d(25), NotesAndLoansPayable: d(40), CommercialPaper: d(30) };
    expect(ok({ ...t, ...debt }).field("bridge.debt")).toMatchObject({ value: 565, status: "review" });
  });

  it("flags debt when the current portion cannot be found", () => {
    const t = base();
    delete t.LongTermDebtCurrent;
    expect(ok(t).field("bridge.debt")).toMatchObject({ value: 500, status: "review" });
  });

  it("flags debt lines that do not add up to the total in the same filing", () => {
    for (const total of [480, 560]) {
      expect(ok({ ...base(), LongTermDebt: [at(E25, total, "2026-02-20")] }).field("bridge.debt").status).toBe("review");
    }
    expect(ok({ ...base(), LongTermDebt: [at(E25, 525, "2026-02-20")] }).field("bridge.debt").status).toBe("mapped");
  });

  it("skips a zero left in a tag the filer no longer uses", () => {
    const t = base();
    t.RevenueFromContractWithCustomerExcludingAssessedTax = t.Revenues!;
    t.Revenues = [year(E25, 0, "2026-02-20")];
    expect(ok(t).model.historicals[1].revenue.value).toBe(1100);
  });

  it("flags totals that disagree within one filing", () => {
    const t = base();
    t.DepreciationAndAmortization = [year(E25, 90, "2026-02-20")];
    expect(ok(t).field("historicals.2025.da").reasons.join()).toContain("more than one total: 44, 90");
  });

  it("ignores rounded figures from proxy statements", () => {
    const t = base();
    t.NetIncomeLoss!.push(year(E25, 101, "2026-02-25", "DEF 14A"));
    expect(ok(t).model.historicals[1].netIncome.value).toBe(100);
  });

  it("labels a 52-week year by the month end it closes on", () => {
    const end = "2026-01-03";
    const t = Object.fromEntries(Object.entries(base()).map(([k, fs]) => [k, fs.filter((f) => f.end === E25).map((f) => ({ ...f, end, ...(f.start ? { start: "2024-12-29" } : {}) }))]));
    const { model } = ok(t);
    expect(model.historicals[0].year).toBe(2025);
    expect(model.meta.fiscalYearEnd).toBe("12-31");
  });

  it("refuses financial companies, stale filers and filers without US GAAP data", () => {
    expect(draft(base(), "2026-03-01", { ...info, sic: "6021" })).toMatchObject({ ok: false });
    expect(draft(base(), "2028-01-01")).toMatchObject({ ok: false });
    expect(draftModel({ cik: 1, facts: {} }, info, "2026-03-01")).toMatchObject({ ok: false });
  });
});

describe("client", () => {
  const client = (statuses: number[], over: Partial<ClientOptions> = {}) => {
    const calls: string[] = [];
    const waits: number[] = [];
    const o: ClientOptions = {
      userAgent: "test",
      fetch: async (url, init) => {
        calls.push(`${init.headers["User-Agent"]} ${url}`);
        const status = statuses.shift() ?? 200;
        return { ok: status === 200, status, json: async () => ({ "0": { cik_str: 7, ticker: "BRK-B" } }) };
      },
      sleep: async (ms) => void waits.push(ms),
      ...over,
    };
    return { o, calls, waits };
  };

  it("retries busy responses with growing waits", async () => {
    const c = client([429, 503]);
    await fetchCompany(7, c.o);
    expect(c.waits).toEqual([1000, 2000]);
    expect(c.calls[0]).toBe("test https://data.sec.gov/submissions/CIK0000000007.json");
  });

  it("does not retry a refusal and says how to fix it", async () => {
    const c = client([403]);
    await expect(fetchCompany(7, c.o)).rejects.toThrow("BALLPARK_SEC_USER_AGENT");
    expect(c.calls).toHaveLength(1);
  });

  it("uses a stored response without a request", async () => {
    const c = client([], { load: async () => ({}) });
    await fetchCompany(7, c.o);
    expect(c.calls).toHaveLength(0);
  });

  it("resolves tickers, and takes a CIK as given", async () => {
    expect(await resolveCik("brk.b", client([]).o)).toBe(7);
    expect(await resolveCik("0000320193", client([]).o)).toBe(320193);
    await expect(resolveCik("NOPE", client([]).o)).rejects.toThrow(EdgarError);
  });
});
