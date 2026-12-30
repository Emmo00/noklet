import { NextRequest, NextResponse } from 'next/server';

const APP_SUBDOMAIN_HOSTS = new Set(['app.noklet.me', 'app.localhost']);

export function middleware(req: NextRequest) {
  const hostHeader = req.headers.get('host') ?? '';
  const hostname = hostHeader.split(':')[0].toLowerCase();

  if (!APP_SUBDOMAIN_HOSTS.has(hostname)) {
    return NextResponse.next();
  }

  const { pathname } = req.nextUrl;

  // Pass through API routes, Next internals, popup/diagnostic routes, and static assets.
  if (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/_next/') ||
    pathname === '/popup' ||
    pathname === '/prf-test' ||
    pathname === '/docs' ||
    pathname === '/icon.svg' ||
    pathname === '/favicon.ico' ||
    /\.[a-zA-Z0-9]+$/.test(pathname)
  ) {
    return NextResponse.next();
  }

  // Keep app.noklet.me clean at root `/` instead of `/app`.
  if (pathname === '/app' || pathname.startsWith('/app/')) {
    const cleanUrl = req.nextUrl.clone();
    cleanUrl.pathname = pathname.slice(4) || '/';
    return NextResponse.redirect(cleanUrl, 308);
  }

  if (pathname === '/') {
    const rewriteUrl = req.nextUrl.clone();
    rewriteUrl.pathname = '/app';
    return NextResponse.rewrite(rewriteUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
