import { Thumbnail, VideoDetails, VideoState } from "~shared/playerstatestore/types";
import {
  DiscordPresenceSettings,
  DiscordPresenceStatusDisplay,
  DiscordPresenceTimestampsMode
} from "~shared/integrations/discord-presence/settings";
import {
  DiscordActivity,
  DiscordActivityStatusDisplayType,
  DiscordActivityType
} from "./minimal-discord-client/types";

const MAX_TEXT_LENGTH = 128;
const MIN_TEXT_LENGTH = 2;
const MAX_THUMBNAIL_URL_LENGTH = 256;
const FALLBACK_ACTIVITY_NAME = "YouTube Music";

export type DiscordPresenceTemplateContext = {
  title: string;
  artist: string;
  album: string;
  duration: string;
};

export function getHighestResThumbnail(thumbnails: Thumbnail[]): string | undefined {
  if (!thumbnails?.length) return undefined;

  return thumbnails.reduce(
    (accumulator, current) => (current.height * current.width <= accumulator.height * accumulator.width ? accumulator : current),
    thumbnails[0]
  ).url;
}

function getSmallImageKey(state: VideoState) {
  // Developer Note:
  // You can add "-invert" to the end of the image key to invert (Black with White Border)
  switch (state) {
    case VideoState.Playing: {
      return "play-border";
    }
    default: {
      return "pause-border";
    }
  }
}

function getSmallImageText(state: VideoState) {
  switch (state) {
    case VideoState.Playing: {
      return "Playing";
    }
    default: {
      return "Paused";
    }
  }
}

export function stringLimit(str: string, limit: number, minimum: number) {
  if (str.length > limit) {
    return str.substring(0, limit - 3).trim() + "...";
  }
  if (str.length < minimum) {
    return str.padEnd(minimum, "​"); // There's a zero width space here
  }
  return str;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";

  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const remainingSeconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${remainingSeconds.toString().padStart(2, "0")}`;
  }

  return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
}

export function renderTemplate(template: string, context: DiscordPresenceTemplateContext, fallback: string): string {
  const rendered = template
    .replace(/\{(title|artist|album|duration)\}/gi, (_match, key: string) => {
      return context[key.toLowerCase() as keyof DiscordPresenceTemplateContext] ?? "";
    })
    .trim();

  return rendered.length > 0 ? rendered : fallback;
}

export function buildDiscordPresenceActivity({
  videoDetails,
  videoState,
  progress,
  settings,
  now = Date.now(),
  ytmdPlayBaseUrl
}: {
  videoDetails: VideoDetails;
  videoState: VideoState;
  progress: number;
  settings: DiscordPresenceSettings;
  now?: number;
  ytmdPlayBaseUrl?: string;
}): DiscordActivity {
  const { title, author, album, id, thumbnails, durationSeconds, channelId, albumId, isLive } = videoDetails;
  const thumbnail = getHighestResThumbnail(thumbnails);
  const templateContext: DiscordPresenceTemplateContext = {
    title: title ?? "",
    artist: author ?? "",
    album: album ?? "",
    duration: formatDuration(durationSeconds)
  };

  const detailsFallback = title || author || FALLBACK_ACTIVITY_NAME;
  const stateFallback = author || title || FALLBACK_ACTIVITY_NAME;
  const renderedDetails = renderTemplate(settings.detailsTemplate, templateContext, detailsFallback);
  const renderedState = renderTemplate(settings.stateTemplate, templateContext, stateFallback);
  const details = stringLimit(renderedDetails, MAX_TEXT_LENGTH, MIN_TEXT_LENGTH);
  const state = stringLimit(renderedState, MAX_TEXT_LENGTH, MIN_TEXT_LENGTH);
  const isCombinedStatus = settings.statusDisplayType === DiscordPresenceStatusDisplay.ArtistAndSongTitle;
  // Use the activity name for the combined status line so details/state stay as separate card lines.
  const activityName = isCombinedStatus
    ? stringLimit(`${renderedState} — ${renderedDetails}`, MAX_TEXT_LENGTH, MIN_TEXT_LENGTH)
    : undefined;
  const statusDisplayType = isCombinedStatus
    ? DiscordPresenceStatusDisplay.ActivityName
    : settings.statusDisplayType;

  let timestamps: DiscordActivity["timestamps"];
  if (videoState === VideoState.Playing && settings.timestampsMode !== DiscordPresenceTimestampsMode.Disabled) {
    const start = now - Math.max(0, progress) * 1000;
    if (settings.timestampsMode === DiscordPresenceTimestampsMode.Progress && !isLive && durationSeconds > 0) {
      timestamps = {
        start,
        end: start + durationSeconds * 1000
      };
    } else {
      timestamps = { start };
    }
  }

  const assets: NonNullable<DiscordActivity["assets"]> = {};
  if (settings.showAlbumArt) {
    assets.large_image =
      thumbnail && thumbnail.length > 0 && thumbnail.length <= MAX_THUMBNAIL_URL_LENGTH ? thumbnail : "ytmd-logo";
    if (album) {
      assets.large_text = stringLimit(album, MAX_TEXT_LENGTH, MIN_TEXT_LENGTH);
    }
    if (settings.clickableLinks && albumId) {
      assets.large_url = `https://music.youtube.com/browse/${albumId}`;
    }
  }
  if (settings.showStatusIcon) {
    assets.small_image = getSmallImageKey(videoState);
    assets.small_text = getSmallImageText(videoState);
  }

  const buttons: NonNullable<DiscordActivity["buttons"]> = [];
  // Discord only allows http(s) URLs for buttons. The local redirect server turns the http URL into a ytmd:// deep link.
  if (settings.showButtonYtmd && ytmdPlayBaseUrl && /^https?:\/\//.test(ytmdPlayBaseUrl)) {
    buttons.push({
      label: "Play on YTMDesktop",
      url: `${ytmdPlayBaseUrl.replace(/\/+$/, "")}/play/${encodeURIComponent(id)}`
    });
  }
  if (settings.showButtonYoutubeMusic) {
    buttons.push({
      label: "Play on YouTube Music",
      url: `https://music.youtube.com/watch?v=${encodeURIComponent(id)}`
    });
  }

  return {
    name: activityName,
    type: settings.activityType as unknown as DiscordActivityType,
    status_display_type: statusDisplayType as unknown as DiscordActivityStatusDisplayType,
    details,
    details_url: settings.clickableLinks ? `https://music.youtube.com/watch?v=${encodeURIComponent(id)}` : undefined,
    state,
    state_url: settings.clickableLinks ? `https://music.youtube.com/channel/${channelId}` : undefined,
    timestamps,
    assets: Object.keys(assets).length > 0 ? assets : undefined,
    instance: false,
    buttons: buttons.length > 0 ? buttons : undefined
  };
}
