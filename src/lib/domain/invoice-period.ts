import { ValidationError } from "@/lib/domain/errors";

export function invoicePeriod(issueDate: string, financialYearBased: boolean): { sequenceKey: string; financialYearStart?: number } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) throw new ValidationError("Invalid invoice issue date");
  const year = Number(issueDate.slice(0, 4));
  const month = Number(issueDate.slice(5, 7));
  if (month < 1 || month > 12) throw new ValidationError("Invalid invoice issue month");
  const financialYearStart = month >= 4 ? year : year - 1;
  return {
    sequenceKey: financialYearBased ? `invoice:fy:${financialYearStart}` : `invoice:calendar:${year}`,
    financialYearStart: financialYearBased ? financialYearStart : undefined,
  };
}
