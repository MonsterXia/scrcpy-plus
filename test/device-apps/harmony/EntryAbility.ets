// SPDX-License-Identifier: MIT
import { UIAbility } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';

export default class EntryAbility extends UIAbility {
  public onWindowStageCreate(stage: window.WindowStage): void {
    stage.loadContent('pages/Index');
    stage.getMainWindowSync().setWindowKeepScreenOn(true).catch(() => {});
  }
}
