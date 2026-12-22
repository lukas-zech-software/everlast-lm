export const DAY_MS = 86_400_000;

export function completeUtcDays(generatedAt, days) {
  const end = new Date(generatedAt);
  end.setUTCHours(0, 0, 0, 0);
  const start = new Date(end.getTime() - days * DAY_MS);
  return {
    start,
    end,
    byDay: Array.from({ length: days }, (_, index) => ({
      date: new Date(start.getTime() + index * DAY_MS).toISOString().slice(0, 10),
      totalRequests: 0,
      errorRequests: 0,
    })),
  };
}
