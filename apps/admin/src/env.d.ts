/// <reference types="vite/client" />

declare const __APP_ENV__: string | undefined;

interface ImportMetaEnv {
  /** Public folder URL of the tutorial clips (see @entrelacos/ui/tutorial-video). */
  readonly VITE_TUTORIAL_VIDEO_BASE_URL?: string;
}
