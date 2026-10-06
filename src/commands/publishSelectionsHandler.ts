import { app } from 'photoshop'
import { publishCode } from '../photoshop/publishCode';
import { publishImages } from '../photoshop/publishImages';
import { exportDocumentAsPng } from '../photoshop/exportDocument';
import {getFolder, isFile, isFolder} from '../utils/storage'
import {initOutFolder} from './publishCodeHandler'

const executeAsModal = require("photoshop").core.executeAsModal;

export const publishSelectionsHandler = async (props, srcFolder, outFolder): Promise<string>  => {

  let selections = props.selections.filter(item=>item.selected);

  if ((selections.length ==0) && props.isAll ){
    selections = props.selections;
  }
  try{
    console.log("initOutFolder", outFolder.nativePath)
    await initOutFolder(outFolder);
  }catch(e){
    return "Error: App/book folder is not found. Settings > New/Select Project"
  }

  // TODO props.textRange
  //
  //
  try{
    var start = new Date().getTime();
    console.log("srcFolder", srcFolder.nativePath)
    for( const item of selections){
      const psd = await srcFolder.getEntry(item.name)
      await executeAsModal(async()=>{
        console.log("app.open", item.name)
        const doc = await app.open(psd);
        console.log("app.open done")
        if (props.isExportCode)
          await publishCode(outFolder)
        if (props.isExportImages)
          await publishImages(outFolder, false)
        if (props.isExportThumbnails){
          await exportDocumentAsPng(outFolder);
        } else {
          // Closing modifies Photoshop's state, so it has to happen inside the
          // same modal scope as the export. Called from outside, current
          // Photoshop builds reject it with "saveDocumentSelection may modify the
          // state of Photoshop. Such events are only allowed from inside a modal
          // scope", which reaches the user as a toast saying "Error in publish
          // all" — after the publish itself has already succeeded.
          //
          // `doc` rather than `app.activeDocument`: it is the document this
          // iteration opened, and the active one may have moved on.
          await doc.closeWithoutSaving();
        }
      },{ "commandName": "Opening..." })
    }

    // Some loops and other actions
    var end = new Date().getTime();
    console.log(selections.length + " files are published in ", (end - start)/1000, "sec");
    return selections.length + " files are published in " + (end - start)/1000 +"sec"

  }catch(e){
    console.log(e)
    return "Error in publish all"
  }
}

