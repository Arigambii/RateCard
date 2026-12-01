export const PRODUCT: Readonly<{name: string; tagline: string; version: string}>;
export const healthPath: '/api/v1/health';
export interface HealthResponse { status: 'ok'; service: 'platform-api'; version: string }
export function healthResponse(): HealthResponse;
export function isHealthResponse(value: unknown): value is HealthResponse;
export function checkHealth(baseUrl: string, fetcher?: typeof fetch): Promise<HealthResponse>;
