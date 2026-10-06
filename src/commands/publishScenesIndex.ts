import { app } from 'photoshop'
import {normalizePath, isFile} from '../utils/storage'
//
const fs = require('uxp').storage.localFileSystem;
import * as Mustache from 'mustache'

export const publishScenesIndex = async (selections, outFolder, isActiveDocument?) => {
  // const scenesFolder = await getFolder('scenes', outFolder);
  const pluginFolder  = await fs.getPluginFolder();
  const template  = await pluginFolder.getEntry("kwik/base-proj/Solar2D/lua_modules/kwiksher/resources/template/index.lua");
  const data = await template.read()
  const pages = selections.map(v=>{
    // console.log(v)
    return v.name.replace(".psd", "")
  })
  const out = Mustache.render(data, {"pages":pages});
  try{
    const file = await outFolder.createFile("index.lua",{overwrite: true});
    await file.write(out);
    console.log(out)
  }catch(e) {
    console.log(e)
  }
  const page = isActiveDocument?app.activeDocument.name.replace(".psd", ""):pages[0]
  const templateMain  = await pluginFolder.getEntry("kwik/base-proj/Solar2D/lua_modules/kwiksher/resources/template/main.lua");
  const dataMain = await templateMain.read()
  const indexOfFirst = pages.indexOf(page) + 1;
  const outMain = Mustache.render(dataMain, {book:outFolder.name, sceneIndex:indexOfFirst, 'page':page, 'lang':""} );
  try{

    const path = outFolder.nativePath+"/../../..";
    const normalizedPath = normalizePath(path);
    const fileUrl = `file:///${encodeURI(normalizedPath.replace(/^\/?/, ''))}`;
    const rootFolder = await fs.getEntryWithUrl(fileUrl);

    //const rootFolder = await fs.getEntryWithUrl(`file:${path}`);

   console.log("main.lua", fileUrl)


    let file = null
    if (await isFile("main.lua", rootFolder)) {
      console.log("main.lua exsits");
  } else {
      file = await rootFolder.createFile("main.lua", { overwrite: true })
      await file.write(outMain);
    }
    // console.log(outMain)
  }catch(e) {
    console.log(e)
  }
}

