import EventEmitter from "events";
import IPCClient, { OPCode } from "./ipc";
import { DiscordActivity } from "./types";
import { randomUUID } from "crypto";
import log from "electron-log";
import { existsSync, statSync } from "node:fs";

function directoryExists(dirPath: string): boolean {
  try {
    return existsSync(dirPath) && statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

const FLATPAK_DISCORD_DIRS = [
  "com.discordapp.Discord",
  "com.discordapp.DiscordCanary",
  "dev.vencord.Vesktop",
  "dev.vencord.VesktopCanary"
];

function getIPCPaths(): string[] {
  if (process.platform === "win32") {
    return Array.from({ length: 10 }, (_, id) => `\\\\?\\pipe\\discord-ipc-${id}`);
  }

  const envPrefixes = [process.env.XDG_RUNTIME_DIR, process.env.TMPDIR, process.env.TMP, process.env.TEMP]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .map(value => value.replace(/\/+$/, ""));
  const prefixes = [...new Set([...envPrefixes, "/tmp"])];

  const paths: string[] = [];
  const addPaths = (dir: string) => {
    for (let id = 0; id < 10; id++) {
      const ipcPath = `${dir}/discord-ipc-${id}`;
      if (!paths.includes(ipcPath)) paths.push(ipcPath);
    }
  };

  for (const prefix of prefixes) {
    // Native builds, including custom clients such as Vesktop, use the runtime directory directly
    addPaths(prefix);

    const snapDir = `${prefix}/snap.discord`;
    if (directoryExists(snapDir)) {
      addPaths(snapDir);
    }

    for (const flatpakDir of FLATPAK_DISCORD_DIRS) {
      const flatpakPath = `${prefix}/app/${flatpakDir}`;
      if (directoryExists(flatpakPath)) {
        addPaths(flatpakPath);
      }
    }
  }

  return paths;
}

export default class DiscordClient extends EventEmitter {
  private clientId: string | null = null;
  private connectionPromise: Promise<void> | null = null;
  private ipcClient = new IPCClient();
  private connected = false;

  constructor(clientId: string) {
    super();

    this.clientId = clientId;
  }

  public connect() {
    if (this.connectionPromise) return this.connectionPromise;
    this.ipcClient.removeAllListeners();

    const ipcPaths = getIPCPaths();

    // Promise chaining is OK here, we're looping through different IPC paths and seeing which one works
    // eslint-disable-next-line no-async-promise-executor
    this.connectionPromise = new Promise(async (resolve, reject) => {
      log.debug(`dipc: initiated connection loop over ${ipcPaths.length} paths`);
      for (const ipcPath of ipcPaths) {
        try {
          await new Promise<void>((ipcResolve, ipcReject) => {
            log.debug("dipc: connecting to discord at", ipcPath);
            this.ipcClient.once("close", () => {
              this.ipcClient.removeAllListeners();
              log.debug("dipc: failed to connect to discord at", ipcPath);
              ipcReject();
            });
            this.ipcClient.once("error", error => {
              log.debug("dipc: socket error connecting to discord", error);
            });
            this.ipcClient.once("connect", () => {
              log.debug("dipc: connected to discord at", ipcPath);
              this.ipcClient.removeAllListeners();
              ipcResolve();
            });
            this.ipcClient.connect(ipcPath);
          });

          this.connected = true;
          this.ipcClient.send(
            {
              v: 1,
              client_id: this.clientId
            },
            OPCode.HANDSHAKE
          );
          this.emit("connect");

          this.ipcClient.on("close", () => {
            this.connected = false;
            this.emit("close");
          });
          this.ipcClient.on("data", (op: OPCode, json: unknown) => {
            switch (op) {
              case OPCode.PING: {
                this.ipcClient.send(json, OPCode.PONG);
                break;
              }

              default: {
                break;
              }
            }
          });

          this.connectionPromise = null;
          resolve();

          return;
        } catch {
          // Try the next IPC path
        }
      }

      this.connectionPromise = null;
      reject();
    });

    return this.connectionPromise;
  }

  public close() {
    if (this.connected) {
      this.ipcClient.once("close", () => {
        this.ipcClient.removeAllListeners();
      });
      this.ipcClient.close();
    }
  }

  public destroy() {
    this.connected = false;
    this.removeAllListeners();
    this.ipcClient.destroy();
  }

  public setActivity(activity: DiscordActivity) {
    this.ipcClient.send({
      cmd: "SET_ACTIVITY",
      args: {
        pid: process.pid,
        activity
      },
      nonce: randomUUID()
    });
  }

  public clearActivity() {
    this.ipcClient.send({
      cmd: "SET_ACTIVITY",
      args: {
        pid: process.pid
      },
      nonce: randomUUID()
    });
  }
}
