// SPDX-License-Identifier: MIT
import { common } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { fileIo as fs } from '@kit.CoreFileKit';
import { preferences } from '@kit.ArkData';
import audio from '@ohos.multimedia.audio';
import { webview } from '@kit.ArkWeb';

@Entry
@Component
struct Index {
  @State flags: string = 'READING';
  @State sites: number = 0;
  @State taps: number = 0;
  @State beat: number = 0;
  @State view: string = 'NORMAL';
  @State webStatus: string = 'LOCAL';
  @State level: string = 'Level waiting';
  @State trace: string = 'Trace 0';
  @State focusHere: boolean = false;
  private strokes: number[] = [0,0,0,0,0,0,0,0];
  private timer: number = -1;
  private one: webview.WebviewController = new webview.WebviewController();
  private two: webview.WebviewController = new webview.WebviewController();

  private ctx(): common.UIAbilityContext {
    return this.getUIContext().getHostContext() as common.UIAbilityContext;
  }

  private value(file: string): string {
    if (!fs.accessSync(file)) return '0';
    if (fs.readTextSync(file) === 'SP-A-726') return '1';
    return 'X';
  }

  private put(file: string): void {
    let f = fs.openSync(file, fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
    try {
      fs.writeSync(f.fd, 'SP-A-726');
      fs.fsyncSync(f.fd);
    } finally {
      fs.closeSync(f);
    }
  }

  private read(): void {
    try {
      const ctx = this.ctx();
      const prefs = preferences.getPreferencesSync(ctx, {name:'spcheck'});
      const value = prefs.getSync('probe', 'empty');
      const pref = value === 'SP-A-726' ? '1' : value === 'empty' ? '0' : 'X';
      this.flags = 'F' + this.value(ctx.filesDir + '/sp-verify-726.txt') +
        ' C' + this.value(ctx.cacheDir + '/sp-verify-726.txt') + ' P' + pref;
    } catch {
      this.flags = 'READ ERROR';
    }
  }

  private async write(): Promise<void> {
    try {
      const ctx = this.ctx();
      this.put(ctx.filesDir + '/sp-verify-726.txt');
      this.put(ctx.cacheDir + '/sp-verify-726.txt');
      const prefs = preferences.getPreferencesSync(ctx, {name:'spcheck'});
      prefs.putSync('probe', 'SP-A-726');
      await prefs.flush();
      this.read();
    } catch {
      this.flags = 'WRITE ERROR';
    }
  }

  private async orientSample(horizontal: boolean): Promise<void> {
    try {
      const stage = await window.getLastWindow(this.ctx());
      await stage.setPreferredOrientation(horizontal ? window.Orientation.LANDSCAPE : window.Orientation.PORTRAIT);
      this.view = horizontal ? 'WIDE' : 'TALL';
    } catch {
      this.view = 'ROTATION ERROR';
    }
  }

  private levels(): void {
    try {
      const group = audio.getAudioManager().getVolumeManager().getVolumeGroupManagerSync(audio.DEFAULT_VOLUME_GROUP_ID);
      const kind = audio.AudioVolumeType.MEDIA;
      this.level = 'Level ' + group.getVolumeSync(kind) + ' ' + group.getMinVolumeSync(kind) + ' ' +
        group.getMaxVolumeSync(kind) + ' ' + (group.isMuteSync(kind) ? 1 : 0) + ' ' +
        group.getVolumeSync(audio.AudioVolumeType.RINGTONE) + ' ' +
        group.getVolumeSync(audio.AudioVolumeType.ALARM) + ' ' +
        group.getVolumeSync(audio.AudioVolumeType.VOICE_CALL);
    } catch {
      this.level = 'LEVEL ERROR';
    }
  }

  private keyCheck(event: KeyEvent): boolean {
    const codes: number[] = [2054,2055,2049,2012,2013,2014,2015,2016];
    const pos = codes.indexOf(event.keyCode);
    if (pos < 0) return false;
    if (event.type === KeyType.Down) {
      this.strokes[pos] += 1;
      this.trace = 'Trace ' + this.strokes.join(' ');
    }
    return true;
  }

  aboutToAppear(): void {
    this.levels();
    this.read();
    try {
      webview.WebviewController.setWebDebuggingAccess(true);
    } catch {
      this.webStatus = 'DEBUG ERROR';
    }
    this.timer = setInterval(() => { this.beat = (this.beat + 1) % 1000; if (this.beat % 2 === 0) this.levels(); }, 500);
  }

  aboutToDisappear(): void {
    clearInterval(this.timer);
  }

  build() {
    Column({space: 7}) {
      Text('SPProof Harmony').fontSize(20).fontWeight(FontWeight.Bold).fontColor('#152638')
      Text(this.flags).fontSize(20).fontWeight(FontWeight.Bold).fontColor('#086554')
      Row({space: 8}) {
        Button('Mark').onClick(() => { this.write(); })
        Button('Read').onClick(() => { this.read(); })
        Button('Tap ' + this.taps).onClick(() => { this.taps += 1; })
      }
      Row({space: 8}) {
        Button('Wide').onClick(() => { this.orientSample(true); })
        Button('Tall').onClick(() => { this.orientSample(false); })
        Button('Tabs ' + this.sites).onClick(() => { this.sites = (this.sites + 1) % 3; })
      }
      Text(this.view + ' ' + this.webStatus + ' ' + this.beat)
        .fontColor('#152638').backgroundColor(this.beat % 2 === 0 ? '#d2ecff' : '#c4f2d6')
        .fontSize(14).textAlign(TextAlign.Center).width('88%')
      Text(this.level).fontSize(15).fontColor('#152638').textAlign(TextAlign.Center)
      Text(this.trace).fontSize(15).fontColor('#152638').textAlign(TextAlign.Center)
      Text(this.focusHere ? 'Focus ON' : 'Focus OFF')
        .id('instrument').focusable(true).defaultFocus(true).focusOnTouch(true)
        .fontSize(16).padding(8).backgroundColor('#d0e5f0')
        .onFocus(() => { this.focusHere = true; })
        .onBlur(() => { this.focusHere = false; })
        .onClick(() => { this.getUIContext().getFocusController().requestFocus('instrument'); })
        .onKeyEvent((event: KeyEvent) => this.keyCheck(event))
      if (this.sites >= 1) {
        Web({src: $rawfile('one.html'), controller: this.one})
          .javaScriptAccess(false).width('95%').layoutWeight(1)
      }
      if (this.sites === 2) {
        Web({src: $rawfile('two.html'), controller: this.two})
          .javaScriptAccess(false).width('95%').layoutWeight(1)
      }
    }
    .width('100%').height('100%').padding({top: 38, bottom: 28})
    .justifyContent(FlexAlign.Start).backgroundColor('#f6f9fc')
  }
}
