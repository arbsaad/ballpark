import type { FootballRow } from "@ballpark/engine";
import { fmtPrice } from "../lib/format";
import { Section } from "./ui";

/** Smallest "nice" step (1, 2, 5 x 10^n) that gives about `target` intervals over the span. */
function niceStep(span: number, target = 6): number {
  const raw = span / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag;
}

export function FootballField({ rows, base, market }: { rows: FootballRow[]; base: number | null; market: number | null }) {
  if (rows.length === 0) {
    return (
      <Section id="football" title="Football field">
        <p className="note">No range could be computed for the current inputs.</p>
      </Section>
    );
  }
  const values = rows.flatMap((r) => [r.low, r.high]).concat(base !== null ? [base] : [], market !== null ? [market] : []);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const step = niceStep(Math.max(rawMax - rawMin, 1));
  const min = Math.floor((rawMin - step * 0.3) / step) * step;
  const max = Math.ceil((rawMax + step * 0.3) / step) * step;

  const pct = (v: number) => ((v - min) / (max - min)) * 100;
  const at = (v: number) => `${pct(v)}%`;
  // Keeps a centred line label inside the plot when its value is near an edge.
  const labelAt = (v: number) => `clamp(44px, ${at(v)}, calc(100% - 44px))`;
  const ticks: number[] = [];
  for (let t = Math.ceil(min / step) * step; t <= max + 1e-9; t += step) ticks.push(t);
  const summary = [
    ...rows.map((r) => `${r.label}: ${fmtPrice(r.low)} to ${fmtPrice(r.high)}`),
    ...(base !== null ? [`DCF ${fmtPrice(base)}`] : []),
    ...(market !== null ? [`Market ${fmtPrice(market)}`] : []),
  ].join("; ");

  return (
    <Section id="football" title="Football field">
      <div className="ff" role="img" aria-label={`Value per share by method. ${summary}`}>
        <div className="ffplot">
          {ticks.map((t) => (
            <div key={t} className="fftick" style={{ left: at(t) }}>
              <span>{Number.isInteger(step) ? t.toFixed(0) : fmtPrice(t)}</span>
            </div>
          ))}
          {market !== null ? (
            <>
              <div className="ffline market" style={{ left: at(market) }} />
              <span className="fflabel market" style={{ left: labelAt(market) }}>Market {fmtPrice(market)}</span>
            </>
          ) : null}
          {base !== null ? (
            <>
              <div className="ffline dcf" style={{ left: at(base) }} />
              <span className="fflabel dcf" style={{ left: labelAt(base) }}>DCF {fmtPrice(base)}</span>
            </>
          ) : null}
        </div>
        {rows.map((r) => (
          <div key={r.id} className="ffrow">
            <div className="ffname">
              <div>
                {r.label}
                <small>{r.detail}</small>
              </div>
              <span className="ffrange">{fmtPrice(r.low)} to {fmtPrice(r.high)}</span>
            </div>
            <div className="fftrack">
              <div className="ffbar" style={{ left: at(r.low), width: `max(2px, ${pct(r.high) - pct(r.low)}%)` }}>
                <span className="fflow">{fmtPrice(r.low)}</span>
                <span className="ffhigh">{fmtPrice(r.high)}</span>
              </div>
              {r.mid !== null ? <div className="ffmid" style={{ left: at(r.mid) }} /> : null}
            </div>
          </div>
        ))}
      </div>
      <p className="note">
        Value per share. Green ticks mark the base case or peer median. DCF bars cover one step either way on both axes of the sensitivity grid; the scenarios bar runs from the lowest scenario to the highest; peer bars run from the 25th to the 75th percentile of the included peers. None of these are confidence intervals.
      </p>
    </Section>
  );
}
