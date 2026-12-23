"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { saveCanteenMenu } from "@/app/settings/life-actions";
import { Button } from "@/components/ui/Button";
import { ParseLoader } from "@/components/ui/ParseLoader";
import { readJson } from "@/components/ui/retry";
import { useToast } from "@/components/ui/Toast";

type Meals = { breakfast: string[]; lunch: string[]; snacks: string[]; dinner: string[] };
type Menu = Record<string, Meals>;

const DAY = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MEALS: Array<keyof Meals> = ["breakfast", "lunch", "snacks", "dinner"];

/** A CSV line split on commas, quotes respected. */
function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

async function readRows(file: File): Promise<string[][]> {
  if (/\.csv$/i.test(file.name) || file.type === "text/csv") {
    const text = await file.text();
    return text.split(/\r?\n/).map(splitCsv);
  }
  const { readSheet } = await import("read-excel-file/browser");
  const rows = await readSheet(file);
  return rows.map((row) => row.map((cell) => (cell === null || cell === undefined ? "" : cell instanceof Date ? cell.toDateString() : String(cell))));
}

/** The college canteen menu: upload the sheet, check how it was read, keep it. */
export function CanteenMenu({ current, fileName }: { current: Menu | null; fileName: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [proposal, setProposal] = useState<{ menu: Menu; fileName: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const { toast } = useToast();
  const router = useRouter();

  async function onFile(file: File) {
    setError(null);
    setReading(true);
    try {
      const rows = (await readRows(file)).map((r) => r.slice(0, 40)).slice(0, 400);
      const response = await fetch("/api/settings/menu", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rows }),
      });
      const result = await readJson<{ menu: Menu }>(response);
      if (!response.ok || !result.menu) setError(result.error ?? "Could not read that menu.");
      else setProposal({ menu: result.menu, fileName: file.name });
    } catch {
      setError("Could not open that file. Save it as .xlsx or .csv and try again.");
    } finally {
      setReading(false);
      if (input.current) input.current.value = "";
    }
  }

  function keep() {
    if (!proposal) return;
    start(async () => {
      const result = await saveCanteenMenu(proposal.menu, proposal.fileName);
      if (result.error) toast(result.error, "danger");
      else {
        toast("Menu saved. Tomorrow's list picks from it.");
        setProposal(null);
        router.refresh();
      }
    });
  }

  const shown = proposal?.menu ?? current;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={input}
          type="file"
          accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void onFile(file);
          }}
        />
        <Button onClick={() => input.current?.click()} disabled={reading || pending}>
          {current ? "Upload a new menu" : "Upload the canteen menu"}
        </Button>
        {fileName && !proposal ? <span className="text-[13px] text-text-3">Now using {fileName}</span> : null}
      </div>
      {reading ? <ParseLoader label="Reading the menu" /> : null}
      {error ? <p className="text-sec text-c-danger">{error}</p> : null}

      {shown ? (
        <div className="overflow-x-auto rounded-box border border-border">
          <table className="w-full min-w-[560px] border-collapse text-[13px]">
            <thead>
              <tr className="text-left text-text-3">
                <th className="label px-3 py-2 font-normal">day</th>
                {MEALS.map((m) => (
                  <th key={m} className="label px-3 py-2 font-normal">
                    {m}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Object.keys(shown)
                .sort()
                .map((d) => (
                  <tr key={d} className="border-t border-border align-top">
                    <td className="num px-3 py-2 text-text-2">{DAY[Number(d)]}</td>
                    {MEALS.map((m) => (
                      <td key={m} className="px-3 py-2 text-text-2">
                        {shown[d][m].join(", ") || <span className="text-text-3">nothing</span>}
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sec text-text-3">No menu yet. Upload the spreadsheet the canteen sends round (.xlsx or .csv); 1826 reads it into days and meals.</p>
      )}

      {proposal ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={keep} disabled={pending}>
            {pending ? "Saving…" : "Keep this menu"}
          </Button>
          <Button onClick={() => setProposal(null)} disabled={pending}>
            Discard
          </Button>
        </div>
      ) : null}
    </div>
  );
}
