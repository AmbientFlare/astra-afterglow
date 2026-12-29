export const route = (url: string): string => url;
export const withTarget = <T>(url: string, run: (url: string) => Promise<T>): Promise<T> => run(url);
export const isLocal = (_url: string): boolean => false;
export const isRouted = (_url: string): boolean => false;
