# Nametag

A Firefox extension to rename, colour and group tabs, and to save pages that label themselves. For when you have twelve tabs open that are all called the same thing.

- **Rename** a tab. The name stays when the page changes its title or you browse elsewhere in that tab.
- **Colour** a tab with a marker in its title (🔴 🟠 🟡 🟢 🔵 🟣 🟤), or [the whole tab](#colour-the-whole-tab) with a small extra step.
- **Group** tabs using Firefox's own tab groups.
- **Save** pages and searches in a sidebar, in folders. Any tab showing a saved page gets its name and colour by itself.
- Colour or group several tabs at once by selecting them first with Ctrl or Shift.

Needs Firefox 140 or newer on desktop.

## Use

Right-click a tab and open **Nametag**, press `Alt+Shift+R`, or click the toolbar button.

Names and colours are saved with the tab, so they return when Firefox restores your session. Closing a tab and opening the page again starts clean, unless the page is saved.

### Saved pages

Open the sidebar with `Alt+Shift+N`, or right-click a tab and choose **Nametag → Save to sidebar**. Firefox decides which side it sits on: to move it, use the sidebar settings in Firefox.

- A saved page matches **that exact address**. Saving one Path of Exile trade search labels that search, including its live version, and leaves every other search alone.
- Opening a trade search shows its results. The lightning button next to it starts the live search.
- To cover a whole site or section, tick **Also label every page under this address**.
- A name or colour you give a single tab wins over the saved one. **Reset** brings the saved one back.
- Click the dot in front of a saved page to change its colour.
- Folders can have one of the built-in icons or your own image.
- **Export backup** writes everything to a file. **Import backup** adds what is missing and never overwrites.

## Install

Nametag is not on addons.mozilla.org yet. To try it from source, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and pick `src/manifest.json`. Firefox removes temporary add-ons when it closes.

## Colour the whole tab

Firefox doesn't let extensions style individual tabs ([bug 1320585](https://bugzilla.mozilla.org/show_bug.cgi?id=1320585)), but your own stylesheet can. [`userChrome.css`](userChrome.css) colours each tab to match its marker.

1. In `about:config`, set `toolkit.legacyUserProfileCustomizations.stylesheets` to `true`.
2. In `about:support`, open your **Profile Folder** and create a folder named `chrome` in it.
3. Copy `userChrome.css` into that folder. If you already have one, add the contents to it.
4. Restart Firefox.

Mozilla doesn't officially support `userChrome.css`, so a Firefox update can break this part. The names and markers don't depend on it.

## Privacy and permissions

Nametag makes no network requests and collects nothing. Saved pages stay in your Firefox profile.

| Permission | Why |
|---|---|
| Access to all websites | A tab's name can only be changed by changing the page's title, so a small script runs on every page. |
| `tabs`, `tabGroups` | Find the tab you picked and group tabs. |
| `sessions` | Save names and colours with the tab. |
| `storage` | Keep your saved pages. |
| `menus` | Add the right-click menu. |

Good to know:

- Because the page's title really changes, **a website can read the name you give its tab**.
- With `userChrome.css` installed, a website can colour its own tab by starting its title with one of the markers.
- Firefox blocks extensions on some pages, such as `about:` pages and addons.mozilla.org. Tabs showing those can be grouped but not renamed.

## Develop

Needs Node 22 or newer, and Firefox for the browser tests. The extension itself has no dependencies and no build step.

```sh
npm ci
npm test           # unit and architecture tests
npm run test:e2e   # the extension in a real, headless Firefox
npm run check      # lint and all tests
```

To run the lint and fast tests before every push: `git config core.hooksPath .githooks`

## Licence

[MIT](LICENSE). The icons are from [Lucide](https://lucide.dev), under the [ISC and MIT licences](src/ICONS-LICENSE.txt). Not affiliated with Nametag, Inc.
