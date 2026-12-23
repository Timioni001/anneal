import { Config } from "@remotion/cli/config";
Config.setCodec("h264");
Config.setPixelFormat("yuv420p");
Config.setCrf(12);
Config.setVideoImageFormat("jpeg");
Config.setJpegQuality(95);
Config.setOverwriteOutput(true);
Config.setBrowserExecutable("/opt/pw-browsers/chromium");
Config.setChromeMode("chrome-for-testing");
