import { Fragment, type ReactNode } from "react";

import { cn } from "@/lib/cn";

/** A web address in a line, without the full stop or bracket that follows it. */
const URL = /(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]])/;

/** A line with its web addresses as links, shown without the https://. */
function linked(line: string): ReactNode {
  const parts = line.split(URL);
  if (parts.length === 1) return line;
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="break-all text-text underline decoration-border underline-offset-2 hover:decoration-text-2">
        {part.replace(/^https?:\/\/(www\.)?/, "")}
      </a>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

/**
 * Task details as written: paragraphs, "- " bullets, "1. " numbered lines and
 * "> " quotes (a message to paste, kept exactly as it is). A web address
 * outside a quote is a link. Plain React elements, never HTML.
 */
export function RichText({ text, className }: { text: string; className?: string }) {
  const blocks = text.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  return (
    <div className={cn("flex flex-col gap-2 text-sec leading-relaxed text-text-2", className)}>
      {blocks.map((block, i) => {
        const lines = block.split("\n");
        if (lines.every((l) => l.startsWith("- "))) {
          return (
            <ul key={i} className="flex list-disc flex-col gap-1 pl-5">
              {lines.map((l, j) => (
                <li key={j}>{linked(l.slice(2))}</li>
              ))}
            </ul>
          );
        }
        if (lines.every((l) => /^\d+\.\s/.test(l))) {
          return (
            <ol key={i} start={Number(/^\d+/.exec(lines[0])![0])} className="flex list-decimal flex-col gap-1 pl-5">
              {lines.map((l, j) => (
                <li key={j}>{linked(l.replace(/^\d+\.\s/, ""))}</li>
              ))}
            </ol>
          );
        }
        if (lines.every((l) => l.startsWith(">"))) {
          return (
            <blockquote key={i} className="rounded-box border-l-2 border-border bg-surface-2 px-3 py-2 font-mono text-[12px] text-text-2">
              {lines.map((l, j) => (
                <Fragment key={j}>
                  {l.replace(/^>\s?/, "")}
                  {j < lines.length - 1 ? <br /> : null}
                </Fragment>
              ))}
            </blockquote>
          );
        }
        return (
          <p key={i}>
            {lines.map((l, j) => (
              <Fragment key={j}>
                {linked(l)}
                {j < lines.length - 1 ? <br /> : null}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
