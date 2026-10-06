import { app } from 'photoshop'
import { publishCode } from '../photoshop/publishCode';
import { publishImages } from '../photoshop/publishImages';
import { exportDocumentAsPng } from '../photoshop/exportDocument';
import {getFolder, isFile, isFolder} from '../utils/storage'
import {initOutFolder} from './publishCodeHandler'

const executeAsModal = require("photoshop").core.executeAsModal;

/**
 * reasonOf — something a caller can act on, for any shape of throw.
 *
 * The generic String(e) turns a thrown object without a message into
 * "[object Object]" and a bare `throw null` into "null", both of which read like
 * an explanation while explaining nothing.
 */
const reasonOf = (e: any): string => {
  if (e && e.message) return String(e.message)
  if (e === null || e === undefined) return "no reason given"
  const text = String(e)
  if (text !== "[object Object]") return text
  try { return JSON.stringify(e) } catch (_) { return "unprintable error object" }
}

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
        }
      },{ "commandName": "Opening..." })
      if (!props.isExportThumbnails){
       await app.activeDocument.closeWithoutSaving();
      }
    }

    // Some loops and other actions
    var end = new Date().getTime();
    console.log(selections.length + " files are published in ", (end - start)/1000, "sec");
    return selections.length + " files are published in " + (end - start)/1000 +"sec"

  }catch(e){
    console.log(e)
    // Carry the reason out. The caller only ever sees this string, and a bare
    // "Error in publish all" turned a precise Photoshop error - "saveDocumentSelection
    // may modify the state of Photoshop. Such events are only allowed from inside a
    // modal scope" - into a hunt through this console. Keep the leading "Error":
    // the CLI keys off it to tell a returned failure from a success.
    return `Error in publish all: ${reasonOf(e)}`
  }
}

