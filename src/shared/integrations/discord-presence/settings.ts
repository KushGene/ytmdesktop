export enum DiscordPresenceStatusDisplay {
  ActivityName = 0,
  ArtistName = 1,
  SongTitle = 2,
  ArtistAndSongTitle = 3
}

export enum DiscordPresenceActivityType {
  Playing = 0,
  Listening = 2,
  Watching = 3,
  Competing = 5
}

export enum DiscordPresenceTimestampsMode {
  Disabled = 0,
  Progress = 1,
  Elapsed = 2
}

export enum DiscordPresencePauseBehavior {
  HideAfterDelay = 0,
  HideImmediately = 1,
  KeepVisible = 2
}

export type DiscordPresenceSettings = {
  /**
   * Maps to Discord's status_display_type:
   * 0 = activity name, 1 = state, 2 = details
   * 3 is a custom mode that puts the combined state + details text into the activity name field.
   */
  statusDisplayType: DiscordPresenceStatusDisplay;
  /**
   * Maps to Discord's activity type. RPC only supports Playing, Listening, Watching and Competing.
   */
  activityType: DiscordPresenceActivityType;
  /**
   * Template for the activity's details line. Supports {title}, {artist}, {album} and {duration}.
   */
  detailsTemplate: string;
  /**
   * Template for the activity's state line. Supports {title}, {artist}, {album} and {duration}.
   */
  stateTemplate: string;
  timestampsMode: DiscordPresenceTimestampsMode;
  showAlbumArt: boolean;
  showStatusIcon: boolean;
  clickableLinks: boolean;
  showButtonYtmd: boolean;
  showButtonYoutubeMusic: boolean;
  pauseBehavior: DiscordPresencePauseBehavior;
};

export const DEFAULT_DISCORD_PRESENCE_SETTINGS: DiscordPresenceSettings = {
  statusDisplayType: DiscordPresenceStatusDisplay.ArtistName,
  activityType: DiscordPresenceActivityType.Listening,
  detailsTemplate: "{title}",
  stateTemplate: "{artist}",
  timestampsMode: DiscordPresenceTimestampsMode.Progress,
  showAlbumArt: true,
  showStatusIcon: true,
  clickableLinks: true,
  showButtonYtmd: true,
  showButtonYoutubeMusic: false,
  pauseBehavior: DiscordPresencePauseBehavior.HideAfterDelay
};

const STATUS_DISPLAY_VALUES: DiscordPresenceStatusDisplay[] = Object.values(DiscordPresenceStatusDisplay).filter(
  value => typeof value === "number"
) as DiscordPresenceStatusDisplay[];
const ACTIVITY_TYPE_VALUES: DiscordPresenceActivityType[] = Object.values(DiscordPresenceActivityType).filter(
  value => typeof value === "number"
) as DiscordPresenceActivityType[];
const TIMESTAMPS_MODE_VALUES: DiscordPresenceTimestampsMode[] = Object.values(DiscordPresenceTimestampsMode).filter(
  value => typeof value === "number"
) as DiscordPresenceTimestampsMode[];
const PAUSE_BEHAVIOR_VALUES: DiscordPresencePauseBehavior[] = Object.values(DiscordPresencePauseBehavior).filter(
  value => typeof value === "number"
) as DiscordPresencePauseBehavior[];

function pickEnum<T extends number>(value: unknown, allowed: T[], fallback: T): T {
  return typeof value === "number" && allowed.includes(value as T) ? (value as T) : fallback;
}

function pickString(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function pickBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export function resolveDiscordPresenceSettings(settings?: Partial<DiscordPresenceSettings> | null): DiscordPresenceSettings {
  const source = settings ?? {};
  return {
    statusDisplayType: pickEnum(source.statusDisplayType, STATUS_DISPLAY_VALUES, DEFAULT_DISCORD_PRESENCE_SETTINGS.statusDisplayType),
    activityType: pickEnum(source.activityType, ACTIVITY_TYPE_VALUES, DEFAULT_DISCORD_PRESENCE_SETTINGS.activityType),
    detailsTemplate: pickString(source.detailsTemplate, DEFAULT_DISCORD_PRESENCE_SETTINGS.detailsTemplate),
    stateTemplate: pickString(source.stateTemplate, DEFAULT_DISCORD_PRESENCE_SETTINGS.stateTemplate),
    timestampsMode: pickEnum(source.timestampsMode, TIMESTAMPS_MODE_VALUES, DEFAULT_DISCORD_PRESENCE_SETTINGS.timestampsMode),
    showAlbumArt: pickBoolean(source.showAlbumArt, DEFAULT_DISCORD_PRESENCE_SETTINGS.showAlbumArt),
    showStatusIcon: pickBoolean(source.showStatusIcon, DEFAULT_DISCORD_PRESENCE_SETTINGS.showStatusIcon),
    clickableLinks: pickBoolean(source.clickableLinks, DEFAULT_DISCORD_PRESENCE_SETTINGS.clickableLinks),
    showButtonYtmd: pickBoolean(source.showButtonYtmd, DEFAULT_DISCORD_PRESENCE_SETTINGS.showButtonYtmd),
    showButtonYoutubeMusic: pickBoolean(source.showButtonYoutubeMusic, DEFAULT_DISCORD_PRESENCE_SETTINGS.showButtonYoutubeMusic),
    pauseBehavior: pickEnum(source.pauseBehavior, PAUSE_BEHAVIOR_VALUES, DEFAULT_DISCORD_PRESENCE_SETTINGS.pauseBehavior)
  };
}
