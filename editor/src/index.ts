import { createApp } from './app';

export default createApp();

// Internal only. Never store page data, identity or Notion credentials here.
export class VisibilityClaim {
  constructor(private state: DurableObjectState) {}

  async fetch(request: Request): Promise<Response> {
    if (request.method === 'GET' && request.headers.has('X-Catalog-Inspect')) {
      const parked = await this.state.storage.get<{ checkpoint: string }>('pending');
      return new Response(parked?.checkpoint ?? null);
    }
    const token = await request.text();
    const key = request.headers.get('X-Catalog-Key');
    const checkpoint = decodeURIComponent(request.headers.get('X-Catalog-Checkpoint') ?? '');
    if (!token || !['POST', 'DELETE', 'PUT'].includes(request.method)) return new Response(null, { status: 400 });
    const granted = await this.state.storage.transaction(async txn => {
      const owner = await txn.get<string>('owner');
      // Only a finished attempt can park its claim. An exact replay takes
      // exclusive ownership with a fresh token, never by elapsed time.
      if (request.method === 'PUT') {
        if (owner !== token || !key || !checkpoint) return false;
        await txn.put('pending', { key, checkpoint });
        await txn.delete('owner');
      } else if (request.method === 'DELETE') {
        if (owner !== token) return false;
        await txn.delete('owner');
      } else {
        if (owner !== undefined) return false;
        const pending = await txn.get<{ key: string; checkpoint: string }>('pending');
        if (!pending && request.headers.has('X-Catalog-Recover')) return false;
        if (pending && pending.key !== key) return false;
        await txn.put('owner', token);
        if (pending) {
          await txn.delete('pending');
          return pending.checkpoint;
        }
      }
      return true;
    });
    if (typeof granted === 'string') return new Response(granted);
    return new Response(null, { status: granted ? 204 : 409 });
  }
}
