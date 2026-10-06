import { storage } from 'uxp';
import { publishCode } from '../photoshop/publishCode';
import { publishScenesIndex } from './publishScenesIndex';
import {getFolder, isFile, isFolder} from '../utils/storage'

export const publishCodeHandler = async (event, selections, outFolder, isSkipScenes) => {
  if (event.ctrlKey) {
    console.log("crt")
  } else if (event.metaKey) {
    console.log("meta")
  } else {
    console.log(event)
  }

  await initOutFolder(outFolder);
  await publishCode(outFolder);
  if (isSkipScenes == false) {
    await publishScenesIndex(selections, outFolder, true)
  }
}

export const initOutFolder = async(outFolder)=>{
  const entries = await outFolder.getEntries();
  const b = isFolder('models', outFolder);

  if (! await isFolder('models', outFolder)){
    await outFolder.createFolder("models");
  }
  // if (! await isFolder('scenes', outFolder)){
  //   await outFolder.createFolder("scenes");
  // }
  if (! await isFolder('assets', outFolder)){
    const parent = await outFolder.createFolder("assets");
    await parent.createFolder("images");
    await parent.createFolder("thumbnails");
  }else{
    const parent = await getFolder("assets", outFolder);
    if (! await isFolder('images', parent)){
      await parent.createFolder("images");
    }
    if (! await isFolder('thumbnails', parent)){
      await parent.createFolder("thumbnails");
    }
  }
  // if assets/model.lua not exists create it
  const modelFile = await outFolder.createFile("assets/model.lua", {overwrite: false}).catch(e => null);
  if (modelFile) {
    const content = "local M = { audios = {}, sprites = {}, videos = {  } }\nreturn M";
    await modelFile.write(content);
  }
}
