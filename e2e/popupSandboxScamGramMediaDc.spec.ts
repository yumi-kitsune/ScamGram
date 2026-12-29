import {expect} from '@playwright/test';
import {test} from './workerContext';
import {preparePopupSandbox} from './popupSandbox.helpers';

test('the viewer shows the current photo or video DC alongside the gallery position', async({page, hasTouch}) => {
  await page.route('**/sample.mp4', (route) => route.fulfill({path: 'src/tests/fixtures/ephemeralBot/media/video.mp4'}));
  await preparePopupSandbox(page, false, {a11y: !hasTouch});
  if(hasTouch) await page.evaluate(() => window.popupSandbox.setDirection('rtl'));
  await page.evaluate(async() => {
    const {hotReloadGuard} = await window.e2eImport('/src/lib/solidjs/hotReloadGuardProvider.tsx');
    const {getMockManagers} = await window.e2eImport('/src/components/popupSandbox/environment.ts');
    const {makeMessage, photo, audioDocument} = await window.e2eImport('/src/components/popupSandbox/fixtures.ts');
    const {default: player} = await window.e2eImport('/src/components/appMediaPlaybackController.ts');
    const {SETTINGS_INIT} = await window.e2eImport('/src/config/state.ts');
    player.setPlaybackParams({...SETTINGS_INIT.playbackParams, muted: true});
    type Media = {type?: string};
    const mediaUrl = (media: Media) => media.type === 'video' ? '/sample.mp4' : '/assets/img/camomile.jpg';
    getMockManagers().override({
      thumbsStorage: {getCacheContext: (media: Media) => ({url: mediaUrl(media), type: '', downloaded: 1})},
      apiFileManager: {downloadMediaURL: ({media}: {media: Media}) => mediaUrl(media)}
    });
    const video = {...audioDocument, type: 'video', mime_type: 'video/mp4', w: 640, h: 360, duration: 1, attributes: [], dc_id: 4};
    const [first, ...nextTargets] = [
      {_: 'messageMediaPhoto', pFlags: {}, photo},
      {_: 'messageMediaDocument', pFlags: {}, document: video},
      {_: 'messageMediaPhoto', pFlags: {}, photo: {...photo, id: '9003', dc_id: 0}}
    ].map((media, index) => {
      const message = makeMessage({mid: 1001 + index, message: '', media});
      return {message, mid: message.mid, peerId: message.peerId};
    });
    await new hotReloadGuard.AppMediaViewer(true)
    .setSearchContext({peerId: first.peerId, inputFilter: {_: 'inputMessagesFilterPhotoVideo'}, useSearch: false})
    .openMedia({message: first.message, nextTargets});
  });

  const viewer = page.locator('.media-viewer-whole');
  const date = viewer.locator('.media-viewer-date');
  const position = date.locator('.media-viewer-date-extra');
  const [next, prev] = hasTouch ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft'];
  const step = async(key: string) => {
    await page.waitForFunction(() => !window.appMediaViewer.setMoverPromise && !window.appMediaViewer.isOpeningFlight());
    await page.keyboard.press(key);
  };
  await expect(date).toBeVisible();
  await expect(position).toHaveText('1 of 3');
  await expect(date).toContainText('DC 2');
  await step(next);
  await expect(position).toHaveText('2 of 3');
  await expect(viewer.locator('video').first()).toBeAttached();
  await expect(date).toContainText('DC 4');
  await expect(date).not.toContainText('DC 2');
  await step(next);
  await expect(position).toHaveText('3 of 3');
  await expect(date).not.toContainText('DC');
  await step(prev);
  await expect(position).toHaveText('2 of 3');
  await expect(date).toContainText('DC 4');
});
