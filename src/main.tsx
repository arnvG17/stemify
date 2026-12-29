const path = location.pathname.replace(/\.html$/, '');
if (['/studio', '/explain'].includes(path)) {
  void import('./studio');
} else {
  void import('./suite');
}
