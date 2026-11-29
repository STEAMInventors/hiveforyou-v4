import { HiveMark } from "./HiveMark";

export function ReportFooter() {
  return (
    <footer className="no-print flex items-center justify-center gap-2 py-4 text-[13px] text-ink-3" data-testid="report-footer">
      <HiveMark />
      Prepared with HiveForYou
    </footer>
  );
}
