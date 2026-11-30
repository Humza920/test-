import { useEffect, useState } from 'react';

/**
 * Two separate entry points:
 *   #/              employee portal (open with your laptop's serial number)
 *   #/admin/...     admin console (separate login)
 */
export type Route =
  | { name: 'portal' }
  | { name: 'admin' }
  | { name: 'admin-attendance' }
  | { name: 'admin-shifts' }
  | { name: 'admin-locations' }
  | { name: 'admin-limits' }
  | { name: 'admin-device'; serial: string };

const SECTIONS: Record<string, Route['name']> = {
  '/admin/attendance': 'admin-attendance',
  '/admin/shifts': 'admin-shifts',
  '/admin/locations': 'admin-locations',
  '/admin/limits': 'admin-limits',
};

function parse(hash: string): Route {
  const path = hash.replace(/^#/, '') || '/';
  const device = /^\/admin\/device\/(.+)$/.exec(path);
  if (device) return { name: 'admin-device', serial: decodeURIComponent(device[1]) };
  const section = SECTIONS[path];
  if (section) return { name: section } as Route;
  if (path.startsWith('/admin')) return { name: 'admin' };
  return { name: 'portal' };
}

export function href(route: Route): string {
  switch (route.name) {
    case 'admin':
      return '#/admin';
    case 'admin-attendance':
      return '#/admin/attendance';
    case 'admin-shifts':
      return '#/admin/shifts';
    case 'admin-locations':
      return '#/admin/locations';
    case 'admin-limits':
      return '#/admin/limits';
    case 'admin-device':
      return `#/admin/device/${encodeURIComponent(route.serial)}`;
    default:
      return '#/';
  }
}

export function navigate(route: Route): void {
  window.location.hash = href(route);
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(window.location.hash));
  useEffect(() => {
    const onChange = () => {
      setRoute(parse(window.location.hash));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

export function isAdminRoute(route: Route): boolean {
  return route.name !== 'portal';
}
