export type Fetch = (url: string, init: { headers: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export type ClientOptions = {
  fetch: Fetch;
  /** SEC asks automated tools to identify themselves with a name and a contact. */
  userAgent: string;
  /** Returns a stored response, or undefined. With `store`, makes a run repeatable. */
  load?: (name: string) => Promise<unknown>;
  store?: (name: string, body: unknown) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
};

export class EdgarError extends Error {}

const ATTEMPTS = 4;

async function getJson(url: string, name: string, o: ClientOptions): Promise<unknown> {
  const saved = await o.load?.(name);
  if (saved !== undefined) return saved;
  const sleep = o.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  let problem = "";
  for (let i = 0; i < ATTEMPTS; i++) {
    if (i > 0) await sleep(1000 * 2 ** (i - 1));
    let res;
    try {
      res = await o.fetch(url, { headers: { "User-Agent": o.userAgent } });
    } catch (e) {
      problem = e instanceof Error ? e.message : "network error";
      continue;
    }
    if (res.ok) {
      const body = await res.json();
      await o.store?.(name, body);
      return body;
    }
    if (res.status === 404) throw new EdgarError(`SEC has no data at ${url}. Check the ticker or CIK.`);
    if (res.status === 403) throw new EdgarError("SEC refused the request. Set BALLPARK_SEC_USER_AGENT to a name and contact email, as SEC asks.");
    problem = `HTTP ${res.status}`;
    if (res.status !== 429 && res.status < 500) break;
  }
  throw new EdgarError(`Could not read ${url} (${problem}).`);
}

/** A CIK is used as given. A ticker is looked up in SEC's list. */
export async function resolveCik(company: string, o: ClientOptions): Promise<number> {
  if (/^\d{1,10}$/.test(company)) return Number(company);
  const list = (await getJson("https://www.sec.gov/files/company_tickers.json", "company-tickers", o)) as Record<string, { cik_str: number; ticker: string }>;
  const wanted = company.toUpperCase().replace(".", "-");
  const hit = Object.values(list).find((c) => c.ticker === wanted);
  if (!hit) throw new EdgarError(`No SEC filer has the ticker "${company}".`);
  return hit.cik_str;
}

export async function fetchCompany(cik: number, o: ClientOptions): Promise<{ facts: unknown; submissions: unknown }> {
  const id = `CIK${String(cik).padStart(10, "0")}`;
  const submissions = await getJson(`https://data.sec.gov/submissions/${id}.json`, `${id}-submissions`, o);
  const facts = await getJson(`https://data.sec.gov/api/xbrl/companyfacts/${id}.json`, `${id}-facts`, o);
  return { facts, submissions };
}
