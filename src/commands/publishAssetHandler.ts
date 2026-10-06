import { storage } from 'uxp';
import { publishImages } from '../photoshop/publishImages';
import {initOutFolder} from './publishCodeHandler'

export const publishAssetsHandler = async (event,selections, outFolder): Promise<string> => {
  let selectionOnly = false;
  if (event.ctrlKey) {
    console.log("crt")
  } else if (event.metaKey) {
    console.log("meta")
  } else if (event.shiftKey){
    selectionOnly = true;
    console.log(event)
  }

  try{
    await initOutFolder(outFolder);
  }catch(e){
    return "Error: App/book folder is not found. Settings > New/Select Project"
  }

  // const fs = storage.localFileSystem;
  // let bookFolder = await fs.getFolder();
    // open&close
  var start = new Date().getTime();
  await publishImages(outFolder, selectionOnly);
  var end = new Date().getTime();
  return selections.length + " files are published in " + (end - start)/1000 +"sec"

}

