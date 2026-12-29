import { createApp } from './app';

export default createApp();

// Internal only. Never store page data, identity or Notion credentials here.
export class VisibilityClaim {
  constructor(private state: DurableObjectState) {}

  async fetch(request: Request): Promise<Response> {
    const token = await request.text();
    if (!token || !['POST', 'DELETE'].includes(request.method)) return new Response(null, { status: 400 });
    const granted = await this.state.storage.transaction(async txn => {
      const owner = await txn.get<string>('owner');
      if (request.method === 'DELETE') {
        if (owner !== token) return false;
        await txn.delete('owner');
      } else {
        if (owner !== undefined) return false;
        await txn.put('owner', token);
      }
      return true;
    });
    return new Response(null, { status: granted ? 204 : 409 });
  }
}
