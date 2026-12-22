/* Sends the other addresses to throttlecab.com. Test uploads (abc123.throttle-5t9.pages.dev) are left alone.
   app/_routes.json limits this to page addresses, so scripts, styles and sounds are served directly. */
const OLD_HOSTS = ['www.throttlecab.com', 'throttle-5t9.pages.dev'];

export function onRequest({ request, next }){
  const url = new URL(request.url);
  if (!OLD_HOSTS.includes(url.hostname) || url.pathname.startsWith('/api/') || !['GET', 'HEAD'].includes(request.method)) return next();
  return Response.redirect('https://throttlecab.com' + url.pathname + url.search, 302);
}
