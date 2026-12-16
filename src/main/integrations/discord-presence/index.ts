import PlayerStateStore from "../../services/playerstatestore";
import ConfigStore from "../../services/configstore";
import DiscordClient from "./minimal-discord-client";
import log from "electron-log";
import Integration from "../integration";
import MemoryStore from "../../services/memorystore";
import { MemoryStoreSchema } from "~shared/store/schema";
import { PlayerState, VideoDetails, VideoState } from "~shared/playerstatestore/types";
import {
  DiscordPresencePauseBehavior,
  DiscordPresenceSettings,
  resolveDiscordPresenceSettings
} from "~shared/integrations/discord-presence/settings";
import { buildDiscordPresenceActivity } from "./activity";
import PlayRedirectServer from "./play-redirect-server";

const DISCORD_CLIENT_ID = "1143202598460076053";
const PAUSE_HIDE_DELAY = 30 * 1000;

export default class DiscordPresence extends Integration {
  public name = "DiscordPresence";
  public storeEnableProperty: Integration["storeEnableProperty"] = "integrations.discordPresenceEnabled";
  public override disableFlags = ["disable_discord_presence"];

  private discordClient: DiscordClient | null = null;
  private playRedirectServer: PlayRedirectServer | null = null;
  private ready = false;
  private activityDebounceTimeout: NodeJS.Timeout | string | number | undefined = undefined;
  private pauseTimeout: NodeJS.Timeout | string | number | undefined = undefined;
  private connectionRetryTimeout: NodeJS.Timeout | string | number | undefined = undefined;
  private stateCallback: ((event: PlayerState) => void) | null = null;
  private storeUnsubscribe: (() => void) | null = null;

  private videoState: VideoState = VideoState.Unknown;
  private videoDetails: VideoDetails | null = null;
  private progress: number = 0;

  private connectionRetries: number = 0;

  private getSettings(): DiscordPresenceSettings {
    const configStore = this.getService(ConfigStore);
    return resolveDiscordPresenceSettings(configStore.get("discordPresence"));
  }

  private clearActivity() {
    if (this.activityDebounceTimeout) {
      clearTimeout(this.activityDebounceTimeout);
      this.activityDebounceTimeout = undefined;
    }
    this.discordClient?.clearActivity();
  }

  private schedulePauseClear() {
    clearTimeout(this.pauseTimeout);
    this.pauseTimeout = setTimeout(() => {
      this.pauseTimeout = undefined;
      if (!this.discordClient || !this.ready) return;
      this.clearActivity();
    }, PAUSE_HIDE_DELAY);
  }

  private updateActivity(immediate = false) {
    if (!this.ready) return;

    if (this.activityDebounceTimeout) {
      if (!immediate) return;
      clearTimeout(this.activityDebounceTimeout);
      this.activityDebounceTimeout = undefined;
    }

    const sendActivity = () => {
      this.activityDebounceTimeout = undefined;
      if (!this.ready) return;
      if (!this.videoDetails) {
        this.discordClient?.clearActivity();
        return;
      }

      const settings = this.getSettings();
      this.discordClient?.setActivity(
        buildDiscordPresenceActivity({
          videoDetails: this.videoDetails,
          videoState: this.videoState,
          progress: this.progress,
          settings,
          ytmdPlayBaseUrl: this.playRedirectServer?.baseUrl ?? undefined
        })
      );
    };

    if (immediate) {
      sendActivity();
    } else {
      this.activityDebounceTimeout = setTimeout(sendActivity, 1000);
    }
  }

  private handleSettingsChanged() {
    if (!this.ready || !this.videoDetails) return;

    clearTimeout(this.pauseTimeout);
    this.pauseTimeout = undefined;

    const settings = this.getSettings();
    const isPlaying = this.videoState === VideoState.Playing;
    if (!isPlaying && settings.pauseBehavior === DiscordPresencePauseBehavior.HideImmediately) {
      this.clearActivity();
      return;
    }

    this.updateActivity(true);
    if (!isPlaying && settings.pauseBehavior === DiscordPresencePauseBehavior.HideAfterDelay) {
      this.schedulePauseClear();
    }
  }

  private playerStateChanged(state: PlayerState) {
    if (!this.ready) return;

    const { videoDetails, videoProgress, trackState, hasFullMetadata } = state;
    if (!videoDetails) {
      this.videoDetails = null;
      this.videoState = trackState;
      this.progress = 0;
      clearTimeout(this.pauseTimeout);
      this.pauseTimeout = undefined;
      this.clearActivity();
      return;
    }
    const oldState = this.videoState ?? null;
    const oldId = this.videoDetails?.id ?? null;
    const oldProgress = this.progress ?? null;
    this.videoState = trackState;
    this.videoDetails = videoDetails;
    this.progress = Math.floor(videoProgress);
    if (
      hasFullMetadata &&
      (oldState !== this.videoState || oldId !== this.videoDetails.id || Math.abs(this.progress - oldProgress) > 1 || oldProgress > this.progress)
    ) {
      this.updateActivity();
    }

    clearTimeout(this.pauseTimeout);
    this.pauseTimeout = undefined;
    if (state.trackState == VideoState.Playing) return;

    const { pauseBehavior } = this.getSettings();
    if (pauseBehavior === DiscordPresencePauseBehavior.HideImmediately) {
      this.clearActivity();
    } else if (pauseBehavior === DiscordPresencePauseBehavior.HideAfterDelay) {
      this.schedulePauseClear();
    }
  }

  private retryDiscordConnection() {
    if (!this.isEnabled) return;
    if (this.connectionRetries >= 30) {
      const memoryStore = this.getService(MemoryStore<MemoryStoreSchema>);
      memoryStore.set("discordPresenceConnectionFailed", true);
      return;
    }

    this.connectionRetries++;
    log.info(`Connecting to Discord attempt ${this.connectionRetries}/30`);

    clearTimeout(this.connectionRetryTimeout);
    this.connectionRetryTimeout = setTimeout(() => {
      if (!this.discordClient) return;
      this.discordClient.connect().catch(() => this.retryDiscordConnection());
    }, 5 * 1000);
  }

  public onSetup() {}

  public async onEnabled(): Promise<void> {
    if (this.discordClient) return;
    this.playRedirectServer = new PlayRedirectServer();
    await this.playRedirectServer.start();
    this.discordClient = new DiscordClient(DISCORD_CLIENT_ID);

    this.discordClient.on("connect", () => {
      this.ready = true;
      this.connectionRetries = 0;
      const memoryStore = this.getService(MemoryStore<MemoryStoreSchema>);
      memoryStore.set("discordPresenceConnectionFailed", false);
      this.handleSettingsChanged();
    });
    this.discordClient.on("close", () => {
      log.info("Discord connection closed");
      this.ready = false;
      this.retryDiscordConnection();
    });
    this.discordClient.connect().catch(() => this.retryDiscordConnection());
    this.stateCallback = event => {
      this.playerStateChanged(event);
    };

    const playerStateStore = this.getService(PlayerStateStore);
    playerStateStore.on("state-changed", this.stateCallback);

    const configStore = this.getService(ConfigStore);
    this.storeUnsubscribe = configStore.onDidChange("discordPresence", () => {
      this.handleSettingsChanged();
    });
  }

  public onDisabled(): void {
    this.connectionRetries = 0;
    const memoryStore = this.getService(MemoryStore<MemoryStoreSchema>);
    memoryStore.set("discordPresenceConnectionFailed", false);

    clearTimeout(this.activityDebounceTimeout);
    clearTimeout(this.pauseTimeout);
    clearTimeout(this.connectionRetryTimeout);
    this.activityDebounceTimeout = this.pauseTimeout = this.connectionRetryTimeout = undefined;

    if (this.storeUnsubscribe) {
      this.storeUnsubscribe();
      this.storeUnsubscribe = null;
    }

    if (this.stateCallback) {
      const playerStateStore = this.getService(PlayerStateStore);
      playerStateStore.off("state-changed", this.stateCallback);
      this.stateCallback = null;
    }

    this.playRedirectServer?.stop();
    this.playRedirectServer = null;

    if (!this.discordClient) return;
    this.ready = false;
    this.discordClient.destroy();
    this.discordClient = null;
  }
}
