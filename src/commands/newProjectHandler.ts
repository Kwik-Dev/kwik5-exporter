import { storage } from 'uxp';
import {copyAll, getFolder} from '../utils/storage';
import {exportFile} from '../photoshop/exportLayer';
import {alert, showToast} from "../photoshop/scripts";

export const newProjectHandler = async(distFolder, orientation, bookName, withSample, opts: { notify?: boolean } = {} ): Promise<any> =>{
  // Add console logs for debugging
  // console.log("newProjectHandler arguments:");
  // console.log("distFolder:", distFolder);
  // console.log("orientation:", orientation);
  // console.log("bookName:", bookName);
  // console.log("withSample:", withSample);

  // open dialog
  // getFolder

  const fs = storage.localFileSystem;
  // let distFolder = await fs.getFolder();

  const pluginFolder  = await fs.getPluginFolder();
  const photoshopBookSrc = await pluginFolder.getEntry("kwik/base-proj/Photoshop/book") as storage.Folder;
  const photoshopIconSrc = await pluginFolder.getEntry("kwik/base-proj/Photoshop/icon") as storage.Folder;
  const solar2DSrc = await pluginFolder.getEntry("kwik/base-proj/Solar2D") as storage.Folder;
  const baseSrc    = await pluginFolder.getEntry("kwik/base-proj") as storage.Folder;

  const photoshopDist = await getFolder("Photoshop", distFolder);
  const photoshopBookDist = await getFolder(bookName, photoshopDist);
  const photoshopIconDist = await getFolder("icon", photoshopDist);
  const solar2Dist   = await getFolder("Solar2D", distFolder);

  if (withSample){
    await copyAll(photoshopBookSrc, photoshopBookDist);
    await copyAll(photoshopIconSrc, photoshopIconDist);

  }
  await copyAll(solar2DSrc, solar2Dist, ["plugin"]);

  // Copy update_kwik files
  try {
    const userAgent = navigator.userAgent.toLowerCase();

    if (userAgent.includes('darwin')) {
      const installPluginSh = await baseSrc.getEntry("update_kwik.sh") as storage.File;
      await installPluginSh.copyTo(distFolder);
    } else {
      const installPluginBat = await baseSrc.getEntry("update_kwik.bat") as storage.File;
      const installReg = await baseSrc.getEntry("uninstall_solar2d.reg") as storage.File;
      const startBat = await baseSrc.getEntry("startSolar2D.bat") as storage.File;
      await installPluginBat.copyTo(distFolder);
      await installReg.copyTo(distFolder);
      await startBat.copyTo(distFolder);
    }
  } catch (e) {
    console.log("Error copying update_kwik files:", e);
  }

  // https://docs.coronalabs.com/guide/distribution/buildSettings/index.html
  // "portrait"
  // "portraitUpsideDown"
  // "landscapeLeft"
  // "landscapeRight"

  try{
    await exportFile("build.settings", {'portrait':orientation==='portrait'},solar2Dist )

    await exportFile("main.lua",       {'book':bookName, 'page':orientation==='portrait'?"portrait":"landscape", 'lang':""},solar2Dist )

    const appFolder = await getFolder("App", solar2Dist);
    const bookDist = await getFolder(bookName, appFolder);
    // A command has no one to click OK: the CLI reports the result instead.
    if (opts.notify !== false) alert("Done")
    return bookDist;

  }catch(e){
    console.log(e)
  }


  // cp kwik
  //    user choose KwikShelf structure or single structre
  //
  // new psd
  // add the project to the list
  // createPersistentToken(entry)


}

export const newBookHandler = async (
  projectFolder: any,
  bookName: string,
  opts: { notify?: boolean } = {}
): Promise<any> => {
  const fs = storage.localFileSystem;
  const pluginFolder = await fs.getPluginFolder();
  const photoshopBookSrc = await pluginFolder.getEntry("kwik/base-proj/Photoshop/book") as storage.Folder;

  // Find Photoshop folder in projectFolder
  const photoshopDist = await getFolder("Photoshop", projectFolder);
  const photoshopBookDist = await getFolder(bookName, photoshopDist);

  await copyAll(photoshopBookSrc, photoshopBookDist);

  // Also create book folder under Solar2D/App
  const solar2DFolder = await getFolder("Solar2D", projectFolder);
  const appFolder = await getFolder("App", solar2DFolder);
  const bookDist = await getFolder(bookName, appFolder);

  if (opts.notify !== false) alert("Done")

  return bookDist;
}
