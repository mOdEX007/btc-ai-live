// Cloudflare Cron Trigger: */5 * * * *   Secret: GH_DISPATCH_TOKEN
export default {
  fetch() { return new Response('Scheduled only', {status: 404}); },
  async scheduled(event, env) {
    if (!env.GH_DISPATCH_TOKEN) throw Error('Missing GH_DISPATCH_TOKEN');
    if (Date.now()-event.scheduledTime >= 300000) throw Error('Expired trigger');
    const result = await fetch('https://api.github.com/repos/mOdEX007/btc-ai-live/actions/workflows/main.yml/dispatches', {
      method: 'POST', redirect: 'error',
      headers: {
        'User-Agent': 'btc-ai-live-cron',
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer '+env.GH_DISPATCH_TOKEN,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ref:'main', inputs:{mode:'scheduled'}}),
      signal: AbortSignal.timeout(15000)
    });
    if (!result.ok) throw Error('Dispatch failed HTTP '+result.status);
    console.log('GitHub accepted dispatch', result.status, event.scheduledTime);
  }
};
