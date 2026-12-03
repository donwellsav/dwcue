export {};
import type { TestCardConfig } from '../../electron/test-card-config.mjs';
import type { VideoFraming } from '../../electron/video-output-framing.mjs';
import type {
  QuickPlayMutationIdentity,
  QuickPlayMutationRequest,
  QuickPlayMutationResult,
  QuickPlayProjectEnvelope,
} from './quickPlayMutation';
import type { ProjectFileKind } from '../utils/projectFileFormats';
import type { CueSheetExportResult, CueSheetPayload } from './cueSheet';

declare global {
  interface Window {
    electronAPI: {
      selectProjectFolder: () => Promise<string | null>;
      selectProjectFile: () => Promise<string | null>;
      scanMediaFolder: (folder: string) => Promise<{ name: string; files: string[]; skippedFolders: string[] }>;
      readFile: (filePath: string) => Promise<{ success: boolean; data?: string; error?: string }>;
      writeFile: (filePath: string, data: string) => Promise<{ success: boolean; error?: string }>;
      getArchiveDownloadFolder: (file?: File) => Promise<string>;
      getBinaryFileInfo: (filePath: string) => Promise<{
        success: boolean;
        size?: number;
        name?: string;
        error?: string;
      }>;
      readBinaryFileChunk: (filePath: string, offset: number, length: number) => Promise<{
        success: boolean;
        data?: ArrayBuffer;
        error?: string;
      }>;
      downloadArchiveToFile: (request: {
        baseUrl: string;
        token: string;
        folder: string;
        filename: string;
        accessToken?: string;
      }) => Promise<{ success: true; path: string } | { success: false; error?: string }>;
      copyFile: (source: string, destination: string) => Promise<{ success: boolean; error?: string }>;
      ensureDirectory: (dirPath: string) => Promise<{ success: boolean; error?: string }>;
      openFolder: (folderPath: string) => Promise<{ success: boolean; error?: string }>;
      getImportPreferences: () => Promise<{
        preferencesSaved: boolean;
        spotifyDestination: string;
        spotifyRecovery: {
          version: 1;
          activeProjectFolderPath: string;
          destinationParentPath: string;
          projectFolderPath: string;
          url: string;
          playlistName: string;
          audioBitrate: '192k' | '256k' | '320k';
          selectedTrackIds: string[];
          completedTrackIds: string[];
          failedTrackIds: string[];
          pendingTrackIds: string[];
          pendingFiles: string[];
          total: number;
          completed: number;
          groupUuid?: string;
          updatedAt: number;
        } | null;
      }>;
      authorizeDroppedSpotifyFolder: (file: File) => Promise<string>;
      setSpotifyImportDestination: (destination: string) => Promise<boolean>;
      setSpotifyImportRecovery: (recovery: {
        version: 1;
        activeProjectFolderPath: string;
        destinationParentPath: string;
        projectFolderPath: string;
        url: string;
        playlistName: string;
        audioBitrate: '192k' | '256k' | '320k';
        selectedTrackIds: string[];
        completedTrackIds: string[];
        failedTrackIds: string[];
        pendingTrackIds: string[];
        pendingFiles: string[];
        total: number;
        completed: number;
        groupUuid?: string;
        updatedAt: number;
      }) => Promise<boolean>;
      clearSpotifyImportRecovery: (activeProjectFolderPath: string) => Promise<boolean>;
      setCurrentProject: (projectPath: string) => Promise<{ success: boolean }>;
      // File > Export Cue Sheet (PDF): main asks where to save and writes the file.
      exportCueSheet: (sheet: CueSheetPayload) => Promise<CueSheetExportResult>;
      // File > Clean Up Media: main lists the files in the show's media folder
      // that nothing uses and moves the named ones to the Trash. Names only,
      // never a path; main checks each one again before it moves anything.
      media?: {
        listUnused: () => Promise<UnusedMediaList>;
        trashUnused: (names: string[]) => Promise<UnusedMediaTrashResult>;
      };
      keepAwake: (state: { showOpen: boolean; showMode: boolean; playing: boolean }) => Promise<boolean>;
      getFilePath: (file: File) => string | null;
      searchYouTube: (query: string) => Promise<Array<{
        id: string;
        title: string;
        thumbnail: string;
        channelTitle: string;
        length?: string;
        isLive?: boolean;
      }>>;
      getYouTubeInfo: (videoId: string) => Promise<{
        id: string;
        title: string;
        thumbnail: string;
        channelTitle: string;
        length?: string;
        isLive?: boolean;
      }>;
      downloadYouTubeAudio: (
        jobId: string,
        videoId: string,
        title: string,
        projectFolderPath: string,
        outputMode: 'source' | 'mp3' | 'video',
        progressCallback?: (progress: { jobId: string; videoId: string; percentage: number; status: string }) => void
      ) => Promise<{ success: boolean; file: string; fileName: string; title: string }>;
      cancelYouTubeDownload: (jobId: string) => Promise<boolean>;
      preflightSpotify: (jobId: string, url: string) => Promise<{
        preflightId: string;
        playlistName: string;
        totalDuration: number;
        skippedTrackCount: number;
        tracks: Array<{
          id: string;
          title: string;
          artists: string[];
          album: string;
          duration: number;
          coverUrl: string;
          spotifyUrl: string;
        }>;
      }>;
      cancelSpotifyPreflight: (jobId: string) => Promise<boolean>;
      downloadSpotifyAudio: (
        jobId: string,
        url: string,
        destinationParentPath: string,
        selection: {
          preflightId: string;
          selectedTrackIds: string[];
          reusePreviousFolder?: boolean;
          activeProjectFolderPath: string;
          audioBitrate: '192k' | '256k' | '320k';
          existingProjectFolderPath?: string;
        },
        progressCallback?: (progress: {
          jobId: string;
          status: 'preparing' | 'resolving' | 'downloading' | 'importing' |
            'complete' | 'partial' | 'cancelled' | 'error';
          playlistName?: string;
          total: number;
          completed: number;
          message?: string;
        }) => void
      ) => Promise<{
        files: string[];
        total: number;
        completed: number;
        partial: boolean;
        error?: string;
        playlistName: string;
        projectFolderPath: string;
        completedTrackIds: string[];
        failedTrackIds: string[];
        groupUuid?: string;
        preferencesSaved?: boolean;
      }>;
      cancelSpotifyDownload: (jobId: string) => Promise<boolean>;
      finalizeSpotifyImport: (jobId: string, keepFiles: boolean) => Promise<boolean>;
      onMenuNewProject: (callback: () => void) => void;
      onMenuOpenProject: (callback: () => void) => void;
      onMenuSaveProject: (callback: () => void) => void;
      onMenuExportProject: (callback: () => void) => void;
      onMenuExportCueSheet: (callback: () => void) => void;
      onMenuCleanUpMedia: (callback: () => void) => void;
      onMenuImportProject: (callback: () => void) => void;
      onMenuCloseProject: (callback: () => void) => void;
      onMenuOpenRecentProject: (callback: (event: any, projectPath: string) => void) => void;
      onMenuOpenProjectFolder: (callback: () => void) => void;
      onMenuToggleDarkMode: (callback: () => void) => void;
      onMenuChangeAccentColor: (callback: () => void) => void;
      onMenuChangeLanguage: (callback: (event: any, locale: string) => void) => void;
      onMenuShowAbout: (callback: () => void) => void;
      openExternal: (url: string) => Promise<void>;
      openOperatorManual: () => Promise<boolean>;
      updateMenuLanguage: (locale: string) => Promise<{ success: boolean }>;
      getSystemLocale: () => Promise<string>;
      getAvailableLocales: () => Promise<Array<{ code: string; name: string; direction: string }>>;
      getLocaleData: (localeCode: string) => Promise<any>;
      checkForUpdates: (silent?: boolean) => Promise<{ success: boolean; updateInfo?: any; error?: string }>;
      downloadUpdate: () => Promise<{ success: boolean; error?: string }>;
      installUpdate: () => Promise<boolean>;
      getUpdateInstallSupported: () => Promise<boolean>;
      getAppVersion: () => Promise<string>;
      onUpdateAvailable: (callback: (event: any, info: { currentVersion: string; newVersion: string; releaseNotes?: string; releaseDate?: string }) => void) => void;
      onUpdateUpToDate: (callback: (event: any, info: { version: string }) => void) => void;
      onHeaderWarning: (callback: (message: string) => void) => () => void;
      onUpdateDownloadProgress: (callback: (event: any, progress: { percent: number; transferred: number; total: number }) => void) => void;
      onUpdateDownloaded: (callback: (event: any, info: { version: string }) => void) => void;
      onUpdateError: (callback: (event: any, error: string) => void) => void;
      onMenuCheckForUpdates: (callback: () => void) => void;
      syncProjectData: (data: any, identity: QuickPlayMutationIdentity | null, captureSession?: string | null) => void;
      app?: {
        relaunch: () => Promise<boolean>;
        exit: () => Promise<boolean>;
        confirmQuit: (options: {
          stopServer?: boolean;
          installUpdate?: boolean;
          runAfterInstall?: boolean;
        }) => Promise<boolean>;
        onRequestQuit: (callback: () => void) => () => void;
      };
      onOpenFileAssociation: (callback: (event: any, data: { filePath: string; kind: ProjectFileKind }) => void) => void;
      getPendingOpenFile: () => Promise<{ filePath: string; kind: ProjectFileKind } | null>;
      readMidiConfig: () => Promise<Record<string, any>>;
      writeMidiConfig: (config: Record<string, any>) => Promise<{ success: boolean }>;
      // QuickPlay window
      openDetachedQuickPlayWindow: (projectFolderPath: string) => Promise<void>;
      toggleDetachedQuickPlayWindow: () => Promise<void>;
      attachDetachedQuickPlayWindow: () => void;
      forwardShortcutToOperator?: (shortcut: { key: string; code: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean; repeat: boolean }) => void;
      getQuickPlayWindowProjectData: () => Promise<QuickPlayProjectEnvelope>;
      onDetachedQuickPlayWindowOpened: (callback: () => void) => void;
      onDetachedQuickPlayWindowClosed: (callback: () => void) => void;
      onQuickPlayWindowProjectUpdate: (callback: (snapshot: QuickPlayProjectEnvelope) => void) => () => void;
      requestQuickPlayMutation: (request: QuickPlayMutationRequest) => Promise<QuickPlayMutationResult>;
      onQuickPlayMutationRequest: (callback: (request: QuickPlayMutationRequest) => void) => () => void;
      completeQuickPlayMutation: (result: QuickPlayMutationResult) => void;
      // UI mode ("show mode") sync across windows
      broadcastUiMode: (mode: 'edit' | 'playback') => void;
      onUiModeSet: (callback: (event: any, mode: 'edit' | 'playback') => void) => void;
      broadcastQuickPlayGridLayouts: (layouts: string) => void;
      onQuickPlayGridLayoutsSet: (callback: (event: any, layouts: string) => void) => void;
      // Recent-projects history (last 10 canonical shows opened on this client).
      liveplayProjects?: {
        recentList: () => Promise<Array<{ path: string; name: string; folderPath: string; lastOpened: number }>>;
        recentAdd: (entry: { path: string; name?: string; folderPath?: string }) => Promise<Array<{ path: string; name: string; folderPath: string; lastOpened: number }>>;
        recentRemove: (path: string) => Promise<Array<{ path: string; name: string; folderPath: string; lastOpened: number }>>;
        recentClear: () => Promise<Array<never>>;
      };
      // Video Output window (machine-level display assignment; slice 1).
      videoOutput?: {
        open: () => Promise<VideoOutputStatus>;
        close: () => Promise<VideoOutputStatus>;
        status: () => Promise<VideoOutputStatus>;
        restart: () => Promise<VideoOutputStatus>;
        rendererReady: () => Promise<VideoOutputStatus>;
        reportPictureHealth: (health: VideoPictureHealth) => Promise<void>;
        // What the output page really covers, in CSS pixels of its own screen.
        reportViewport: (viewport: {
          innerWidth: number; innerHeight: number; screenWidth: number; screenHeight: number; pixelScale: number;
        }) => Promise<boolean>;
        diagnostics: () => Promise<unknown>;
        listDisplays: () => Promise<VideoOutputDisplay[]>;
        identifyDisplays: () => Promise<VideoOutputDisplay[]>;
        setDisplay: (displayId: string | null) => Promise<VideoOutputStatus>;
        setSignalFormat: (format: string) => Promise<VideoOutputStatus>;
        setFraming: (framing: VideoFraming) => Promise<VideoOutputStatus>;
        setPictureOffset: (ms: number) => Promise<VideoOutputStatus>;
        checkFrame: (request: {
          id: string; serverUrl: string; accessToken: string; sessionId: string;
          uuid: string; fileRevision: string | null; inPoint: number; outPoint: number | null;
        }) => Promise<VideoFrameCheckResult | 'canceled'>;
        cancelFrameCheck: (id: string) => void;
        // Make an H.264 copy of a cue's video beside the original. `path` is
        // the copy; `reason` says why there is none.
        convertCue: (request: { id: string; sessionId: string; uuid: string }) => Promise<VideoConvertResult>;
        cancelConvert: (id: string) => void;
        onConvertProgress: (callback: (progress: { id: string; uuid: string; percent: number }) => void) => () => void;
        // Which other screen a capture may be taken from.
        setCaptureSettings: (displayId: string | null) => Promise<VideoOutputStatus>;
        // A picture of the Video Output, or of that other screen, as a data URL.
        captureStandby: (source: 'output' | 'display', target: VideoStandbyTarget) => Promise<{ image: string }>;
        setTestCard: (show: boolean) => Promise<boolean>;
        setTestCardConfig: (config: TestCardConfig) => Promise<VideoOutputStatus>;
        setTestCardConnection: (connection: { serverUrl: string; accessToken: string } | null) => Promise<VideoOutputStatus>;
        setFullscreen: (on: boolean) => Promise<VideoOutputStatus>;
        toggleFullscreen: (openIfClosed?: boolean) => Promise<VideoOutputStatus>;
        reportPlaybackError: (error: VideoPlaybackError | null) => Promise<VideoOutputStatus>;
        onStatus: (callback: (status: VideoOutputStatus) => void) => () => void;
        onShortcut: (callback: (shortcut: VideoOutputShortcut) => void) => () => void;
      };
    };
  }
  interface UnusedMediaFile {
    name: string;
    size: number;
    // Milliseconds since the epoch.
    modifiedAt: number;
  }
  // 'remote': the files are on the engine's computer. 'no-folder': the show is
  // not saved to a folder here. 'unreadable': the show file or a backup could
  // not be read, so nothing can be called unused.
  type UnusedMediaList =
    | { available: true; files: UnusedMediaFile[]; totalBytes: number }
    | { available: false; reason: 'remote' | 'no-folder' | 'unreadable' };
  // `kept` were left alone: in use again, changed, or no longer there to list.
  interface UnusedMediaTrashResult {
    trashed: string[];
    failed: string[];
    kept: string[];
  }
  type VideoFrameCheckResult ='ok' | 'unreadable' | 'decode' | 'no-frame' | 'in-point' | 'duration' | 'timeout' | 'probe-error';
  type VideoConvertResult =
    | { status: 'converted' | 'reused'; path: string }
    | { status: 'failed' | 'canceled'; reason: VideoConvertFailure | null };
  type VideoConvertFailure = 'remote' | 'missing' | 'no-converter' | 'no-encoder' | 'no-picture'
    | 'already-converted' | 'converter' | 'stalled' | 'write';
  interface VideoOutputShortcut {
    key: string;
    code: string;
    ctrlKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
    metaKey: boolean;
    repeat: boolean;
  }

  interface VideoOutputDisplay {
    id: string;
    index: number;
    label: string;
    width: number;
    height: number;
    primary: boolean;
  }
  interface VideoPlaybackError {
    itemUuid: string | null;
    message: string;
  }

  interface VideoTestCardPlayback {
    cueId: string;
    path: string;
    duration: number;
    description: string;
  }

  interface VideoOutputStatus {
    enabled: boolean;
    open: boolean;
    displayId: string | null;
    captureDisplayId: string | null;
    framing: VideoFraming;
    // How far the picture runs ahead of the sound (ms), for a delaying video chain.
    pictureOffsetMs: number;
    targetId: string | null;
    targetLabel: string | null;
    displays: VideoOutputDisplay[];
    signal?: MacVideoSignalStatus | null;
    warning: 'single-display' | 'display-unassigned' | 'display-missing' | 'display-shared-with-control' | 'display-not-covered' | 'signal-format' | null;
    playbackError: VideoPlaybackError | null;
    rendererReady: boolean;
    rendererResponsive: boolean;
    recoveryRequired: boolean;
    restarting: boolean;
    pictureHealth: (VideoPictureHealth & { receivedAt: number }) | null;
    testCard: boolean;
    testCardConfig: TestCardConfig;
    testCardPlayback: VideoTestCardPlayback | null;
    testCardError: string | null;
    testCardInfo: { displayFrequency: number; network: string[] };
    fullscreen: boolean;
    canToggleFullscreen: boolean;
  }

  interface MacVideoSignalStatus {
    phase: 'idle' | 'checking' | 'current' | 'matched' | 'missing' | 'protected' | 'failed' | 'restoreFailed' | 'mismatch' | 'unavailable' | 'error';
    requested: string;
    chosen: string;
    restoreFailed?: boolean;
    formats: string[];
    nativeModes: Record<string, string>;
    presets: string[];
    canPresent: boolean;
    actual: { width?: number; height?: number; hz?: number; format?: string; interlaced?: boolean };
  }

  // The show a capture is for, and the cue when it is for one.
  interface VideoStandbyTarget {
    identity: QuickPlayMutationIdentity;
    sessionId: string;
    itemUuid: string | null;
  }

  interface VideoPictureHealth {
    itemUuid: string | null;
    sourceItemUuid: string | null;
    fileRevision: string | null;
    preparedSeconds: number | null;
    state: 'idle' | 'still' | 'card' | 'paused' | 'loading' | 'seeking' | 'playing' | 'clock-wait' | 'error';
    mediaTime: number | null;
    presentedFrames: number | null;
    presentedAgeMs: number | null;
    droppedFrames: number | null;
    totalFrames: number | null;
    readyState: number;
  }

  interface ImportMeta {
    client: boolean;
  }
}
