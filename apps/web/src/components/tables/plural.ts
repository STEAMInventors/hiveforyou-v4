/** "1 row" / "2 rows". Use this for every counted noun in the tables UI. */
export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}
