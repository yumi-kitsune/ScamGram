## ScamGram

ScamGram is a fork of Telegram Web K with scam warnings from @ScamTracking. It looks up Telegram user IDs in a public copy of @ScamTracking's index hosted by Countersign. A listed sender gets a red message background and a SCAM badge that opens their topic in @scamtrackinglist. When all selected messages come from one listed sender, their topic appears first in the forward picker. You choose whether to send the messages there. [Open ScamGram](https://yumi-kitsune.github.io/ScamGram/)

On the first visit, ScamGram guides you through opening Telegram’s developer portal, signing in and creating an application under **API development tools**. If you already have an application, use its **App api_id** and **App api_hash**. Return to ScamGram and enter those two values to continue to Telegram sign-in. [Telegram developer portal](https://my.telegram.org/apps) · [Telegram’s instructions](https://core.telegram.org/api/obtaining_api_id)

The browser keeps the pair in IndexedDB for this site, including after you log out. A new browser profile, a different site origin, or clearing site data requires setup again. To correct a value, select **Change Telegram API credentials** on the sign-in screen, or open the client with `?apiSetup=1`. The client uses your credentials to connect directly to Telegram.

Under **Settings → Privacy and Security**, you can enable automatic blocking and spam reporting for a listed user's first direct contact. Reports go to Telegram and the chat history stays available. The Countersign request downloads the whole index and sends no contact IDs or messages.

Open a group’s profile, choose **Members**, and turn on **Scan mode** to check up to 1,000 members Telegram makes visible to your account. The list puts members flagged by Telegram or @ScamTracking first, followed by admins (including the owner), contacts, and everyone else. Members within each tier keep Telegram Web K’s usual activity order. Turn Scan mode off to restore the usual ordering.

When a scan finds flagged accounts, ScamGram tries to copy a report you can paste into a message to the group admin. Each entry includes the account’s Telegram ID and its @ScamTracking topic link when available. **View report** shows the text, and **Copy report** copies it again. If a mobile browser blocks clipboard access, select the text and use the device’s Copy command.

Turn on **Settings → Privacy and Security → Overwatch mode** to watch incoming group messages and joins for this account while ScamGram is running. **Address** opens the triggering message or join and prepares the editable reply “Hey, this is a listed scammer” with a link on “listed scammer” to the account’s @ScamTracking topic. You choose whether to send it. **Dismiss** moves to the next alert. Handled chat–account pairs stay quiet until you choose **Reset handled alerts**. Pending alerts survive reloads and pause while Overwatch is off.


### Developing
Install dependencies with:
```lang=bash
pnpm install
```
This will install all the needed dependencies.


#### Running web-server
Just run `pnpm start` to start the web server and the livereload task.
Open http://localhost:8080/ in your browser for live reload. To develop with the live @ScamTracking feed, use the local static preview below.


#### Building for a static host

```bash
pnpm run build:static
python -m http.server 8000 --bind 127.0.0.1 --directory tmp/static-site
```

Open http://127.0.0.1:8000/tweb/ to preview the production build at a project subpath. The build packages the current bundle and the public assets it needs in `tmp/static-site/tweb/`. To deploy, serve the contents of that directory over HTTPS.

ScamGram fetches @ScamTracking's index directly from Countersign on startup and once an hour while open. A suspended tab checks for an overdue update when you return to it. Countersign allows browser requests from `http://127.0.0.1:8000` and `https://yumi-kitsune.github.io`. If a refresh fails, the open client keeps displaying warnings from its last successful check. Automatic blocking and reporting require a check within the past hour. [@ScamTracking feed on Countersign](https://countersign.chat/api/scammer_ids_v2.json)

#### GitHub Pages

Select **GitHub Actions** as the publishing source in the repository’s **Settings → Pages**. Each push to `master` runs the ScamGram tests and project typecheck, builds the static client, and deploys `tmp/static-site/tweb/` to Pages. Each visitor supplies their own Telegram API credentials in the browser. [Deployment workflow](.github/workflows/scamgram-pages.yml)

Settings shows the upstream version and the first 12 characters of the published ScamGram commit. An open, signed-in tab checks for a new release every 30 minutes. Select **Update** to load it with your saved API credentials.

#### Upstream updates

GitHub Actions checks `morethanwords/tweb` daily at 09:23 UTC. It tests a merge of upstream `master` with ScamGram and publishes it after the checks pass. A conflict or failed check pauses automatic updates and keeps the last working site available.

On opening the public site, ScamGram checks the pause status on the separate `scamgram-sync-status` branch. While paused, it shows a dismissible notice at most once every seven days per browser profile. This request goes to GitHub and contains no Telegram data.

To resume, open the failed run in **Actions → Sync ScamGram with upstream** to see which step failed. Resolve any conflict on ScamGram’s `master` with a normal merge that preserves both histories, or fix the failing check. Choose **Run workflow** on `master`. The notice clears after a successful deployment. [Upstream sync runs](https://github.com/yumi-kitsune/ScamGram/actions/workflows/scamgram-upstream.yml)

GitHub can disable scheduled workflows after 60 days without repository activity. If Actions shows the workflow as disabled, choose **Enable workflow**, then **Run workflow** to check immediately. [GitHub’s scheduling policy](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

### Running in docker

The upstream production image serves the Web K snapshot in `public/`. For ScamGram with personal API setup, deploy the static build described above.

#### Developing: 
* Install dependencies `docker-compose up tweb.dependencies`.
* Run develop container `docker-compose up tweb.develop `.
* Open http://localhost:8080/ in your browser. 

#### Production:
* Run `docker-compose up tweb.production -d` nginx image and container to serve the build
* Open http://localhost:80/ in your browser.

You can use `docker build -f ./.docker/Dockerfile_production -t {dockerhub-username}/{imageName}:{latest} .` to build your production ready image.

### Dependencies
* [BigInteger.js](https://github.com/peterolson/BigInteger.js) ([Unlicense](https://github.com/peterolson/BigInteger.js/blob/master/LICENSE))
* [fflate](https://github.com/101arrowz/fflate) ([MIT License](https://github.com/101arrowz/fflate/blob/master/LICENSE))
* [cryptography](https://github.com/spalt08/cryptography) ([Apache License 2.0](https://github.com/spalt08/cryptography/blob/master/LICENSE))
* [emoji-data](https://github.com/iamcal/emoji-data) ([MIT License](https://github.com/iamcal/emoji-data/blob/master/LICENSE))
* [emoji-test-regex-pattern](https://github.com/mathiasbynens/emoji-test-regex-pattern) ([MIT License](https://github.com/mathiasbynens/emoji-test-regex-pattern/blob/main/LICENSE))
* [tlottie](https://github.com/dkaraush/tlottie) (MIT License)
* [fast-png](https://github.com/image-js/fast-png) ([MIT License](https://github.com/image-js/fast-png/blob/master/LICENSE))
* [opus-recorder](https://github.com/chris-rudmin/opus-recorder) ([BSD License](https://github.com/chris-rudmin/opus-recorder/blob/master/LICENSE.md))
* [Prism](https://github.com/PrismJS/prism) ([MIT License](https://github.com/PrismJS/prism/blob/master/LICENSE))
* [Solid](https://github.com/solidjs/solid) ([MIT License](https://github.com/solidjs/solid/blob/main/LICENSE))
* [TinyLD](https://github.com/komodojp/tinyld) ([MIT License](https://github.com/komodojp/tinyld/blob/develop/license))
* [libwebp.js](https://libwebpjs.appspot.com/)
* fastBlur
* [Mediabunny](https://github.com/Vanilagy/mediabunny) ([Mozilla Public License 2.0](https://github.com/Vanilagy/mediabunny/blob/main/LICENSE))
* [Temml](https://github.com/ronkok/Temml) ([MIT License](https://github.com/ronkok/Temml/blob/main/LICENSE))
* [PDF.js](https://github.com/mozilla/pdf.js) ([Apache License 2.0](https://github.com/mozilla/pdf.js/blob/master/LICENSE)); the character maps, fonts and image decoders it comes with are under their own licences, which the build serves in `pdfjs-licenses/`

### Debugging
You are welcome in helping to minimize the impact of bugs. There are classes, binded to global context. Look through the code for certain one and just get it by its name in developer tools.
Source maps are included in production build for your convenience.

#### Additional query parameters
* **test=1**: to use test DCs
* **debug=1**: to enable additional logging
* **noSharedWorker=1**: to disable Shared Worker, can be useful for debugging
* **http=1**: to force the use of HTTPS transport when connecting to Telegram servers

Should be applied like that: http://localhost:8080/?test=1

#### Taking local storage snapshots
You can also take and load snapshots of the local storage and indexed DB using the `./snapshot-server` [mini-app](/snapshot-server/README.md). Check the `README.md` under this folder for more details.

#### Preview all icons
You can see all the available svg icons by calling the `showIconLibrary()` global function in the browser's console.

### Troubleshooting & Suggesting

If you find an issue with this app or wish something to be added, let Telegram know using the [Suggestions Platform](https://bugs.telegram.org/c/4002).

### Licensing

The source code is licensed under GPL v3. License is available [here](/LICENSE).
