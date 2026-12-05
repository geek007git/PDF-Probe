export function routeFromPath(pathname: string) {
  return pathname.replace(/\/+/g, '/').replace(/\/index\.html$/i, '/').replace(/^\/+|\/+$/g, '')
}
