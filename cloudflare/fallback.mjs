/** Matching assets are served before this handler. Keep neighboring paths and package downloads on the origin. */
export function useOrigin(path) {
  return (path !== '/maglev' && !path.startsWith('/maglev/')) ||
    path === '/maglev/fdroid' || path.startsWith('/maglev/fdroid/');
}

export default {
  fetch(request, env) {
    return useOrigin(new URL(request.url).pathname) ? fetch(request) : env.ASSETS.fetch(request);
  },
};
