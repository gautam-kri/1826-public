import { nowMs as clockMs } from "@/lib/clock";
import { Countdown } from "@/components/countdown/Countdown";
import { Ticker } from "@/components/countdown/Ticker";
import { TodayBar } from "@/components/countdown/TodayBar";

/**
 * The offline shell. Everything here comes from the fixed constants, so it is
 * correct without the network. Data pages say they need a connection instead.
 */
/** Prerendered at build time so the shell is real HTML the SW can precache. */
export default function OfflinePage() {
  const serverNowMs = clockMs();

  return (
    <div className="mx-auto w-full max-w-[960px]">
      <Ticker />
      <Countdown serverNowMs={serverNowMs} />
      <TodayBar serverNowMs={serverNowMs} />
      <p className="text-sec text-text-3">Offline. Reconnect to load anything you have logged.</p>
    </div>
  );
}
