import type { Row } from '@/lib/api/model';

/** What the tank and receiving screens get. */
export type OpsProps = { db: Row; site: string; sites: string[]; save: (kind: string, entry: Row) => Promise<string>; notify: (text: string) => void };
