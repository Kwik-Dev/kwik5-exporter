import { storage } from 'uxp';
import {alert, showToast} from "../photoshop/scripts";
// import Spectrum, { ActionButton } from 'react-uxp-spectrum';
// import StyledComponents from "../components/StyledComponents";

import { isFile } from '../utils/storage';
import { orderBySaved, savedOrderOf } from '../utils/pageOrder';

const app = require("photoshop").app;
const executeAsModal = require("photoshop").core.executeAsModal;

export const selectPSDs = async(setPSDs, setPSDFolder, psdFolder) =>{
  const entries = await psdFolder.getEntries();
  //kwikconfig.json
  let   ignored = [];
  let   filtered = [];
  // The saved page order, as written by setKwikConfig. Until this is applied, a
  // drag-reorder is written to disk and then discarded on the next scan — which
  // is why the list kept "forgetting" the order it had just been given.
  let   savedOrder = [];
  try {
    const configFile = await psdFolder.getEntry("kwikconfig.json")
    const config = JSON.parse((await configFile.read({format: storage.formats.utf8})).toString());
    console.log(config)
    if (config.ignored ){
      for (const entry of config.ignored){
        ignored.push(entry.name);
      }
    }

    savedOrder = savedOrderOf(config.pages);
  } catch (e) {

  }

  const psds = entries.filter(entry=>entry.name.endsWith('.psd'))
  for (const psd of psds) {
    if (ignored.indexOf(psd.name)==-1){
      filtered.push(psd)
    }
  }

  // The saved order is the panel's order, so a drag-reorder survives Open /
  // History / a re-scan. Pages the file does not mention keep their disk order
  // at the end (see utils/pageOrder.ts).
  setPSDs(orderBySaved(filtered, savedOrder));
  setPSDFolder(psdFolder);
  //
  // test open&close
  /*
  try{
    const psd = await psdFolder.getEntry(psds[0].name)
    await executeAsModal(async()=>{
      doc = await app.open(psd);
      doc.closeWithoutSaving();
    },{ "commandName": "Opening..." })
    //doc1 = await app.open(psds[1]);
    //
    //doc1.closeWithoutSaving()
  }catch(e){
    console.log(e)
  }
  */

}

export const selectPSDHandler = async(reset:boolean, setPSDs, setPSDFolder): Promise<storage.Folder>  =>{
  // open dialog
  // getFolder
  const fs = storage.localFileSystem;
  //const pluginFolder  = await fs.getPluginFolder();
  //const tmpltFolder = await pluginFolder.getEntry("kwik/base-proj/Solar2D") as storage.Folder;

  let psdFolder, doc, doc1, tries = 3, success = false;

  if (reset){
    psdFolder = await fs.getFolder();
    localStorage.setItem("persistent-psd-folder", await fs.createPersistentToken(psdFolder));
    success = true;
  }else{
    while (tries > 0) {
        try {
            psdFolder = await fs.getEntryForPersistentToken(localStorage.getItem("persistent-psd-folder"));
            tries = 0;
            success = true;
        } catch (err) {
            alert("Pick a folder with .psd files in it in Photsoshop directory")
            psdFolder = await fs.getFolder();
            localStorage.setItem("persistent-psd-folder", await fs.createPersistentToken(psdFolder));
            tries--;
        }
    }
  }

  if (success) {
    await selectPSDs(setPSDs, setPSDFolder, psdFolder)

  }else{
    // fail gracefully somehow
    alert("failed to select PSD folder")
  }
  return psdFolder
  // cp kwik
  //    user choose KwikShelf structure or single structre
  //
  // new psd
  // add the project to the list
  // createPersistentToken(entry)

}

export const getKwikConfig = async(psdFolder) =>{
  try{
    const configFile = await psdFolder.getEntry("kwikconfig.json")
    const config = JSON.parse((await configFile.read({format: storage.formats.utf8})).toString());
    return config
  }catch(e){
  }
  return {}
}

export const setKwikConfig = async(psdFolder, psds?, bookFolder?, projectFolder?, reset?) =>{
  let file
  let config = {
    "name":"",
    "output":"",
    "pages":[
      {"psd":"", "name":""}
    ],
    "ignored":[]
  }
  try {
    if( !reset && await isFile("kwikconfig.json", psdFolder)){
      config = await getKwikConfig(psdFolder)
      file = await psdFolder.getEntry("kwikconfig.json")
    }else{
      file = await psdFolder.createEntry('kwikconfig.json', {type: storage.types.file, overwrite: true});
    }
    if (bookFolder){
      config.output = bookFolder.nativePath.replace(projectFolder.nativePath, "")
    }
    if (psds){
      const pages = psds.map(item=>{return {"name":item.name, "alias":item.name.split('.')[0]}})
      config.pages = pages;
    }
    await file.write(JSON.stringify(config), {append: false});
  } catch (e) {
    // Silent before: a failed write looked exactly like a saved order, and the
    // next scan quietly reverted it. Say so instead.
    console.warn("exporter: cannot write kwikconfig.json", e);
  }
  return {}
}
export const setDndSorted = (items) =>{
  console.log(items)
}