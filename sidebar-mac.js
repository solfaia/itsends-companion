// Finder Favorites, run with: osascript -l JavaScript sidebar-mac.js add|has|remove /absolute/folder
// macOS has no newer way for this. If a future macOS drops it, the companion tells the person to drag the folder instead.
ObjC.import('Foundation');
const bind = (name, result, args) => ObjC.bindFunction(name, [result, args]);
bind('LSSharedFileListCreate', '@', ['@', '@', '@']); bind('LSSharedFileListCopySnapshot', '@', ['@', '^I']);
bind('LSSharedFileListInsertItemURL', '@', ['@', '@', '@', '@', '@', '@', '@']); bind('LSSharedFileListItemRemove', 'i', ['@', '@']);
bind('LSSharedFileListItemCopyResolvedURL', '@', ['@', 'I', '^@']);
function run(argv) {
  const [action, folder] = argv, list = $.LSSharedFileListCreate($(), $('com.apple.LSSharedFileList.FavoriteItems'), $());
  const items = () => {
    const snapshot = $.LSSharedFileListCopySnapshot(list, Ref()), found = [];
    // 3 = no questions and no mounting of disks while looking.
    for (let i = 0; i < snapshot.count; i++) { const item = snapshot.objectAtIndex(i), url = $.LSSharedFileListItemCopyResolvedURL(item, 3, Ref()); found.push([item, url.isNil() ? '' : ObjC.unwrap(url.path)]); }
    return found;
  };
  const same = () => items().filter(item => item[1] === folder);
  if (action === 'has') return same().length ? 'yes' : 'no';
  if (action === 'remove') { same().forEach(item => $.LSSharedFileListItemRemove(list, item[0])); return same().length ? 'failed' : 'removed'; }
  if (same().length) return 'already';
  const all = items();
  $.LSSharedFileListInsertItemURL(list, all.length ? all[all.length - 1][0] : $(), $(), $(), $.NSURL.fileURLWithPathIsDirectory($(folder), true), $(), $());
  return same().length ? 'added' : 'failed';
}
