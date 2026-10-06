import { storage } from 'uxp';
import {alert, showToast} from "../photoshop/scripts";

// import Spectrum, { ActionButton } from 'react-uxp-spectrum';
// import StyledComponents from "../components/StyledComponents";

const app = require("photoshop").app;
const executeAsModal = require("photoshop").core.executeAsModal;

export const selectProjectBookHandler = async (reset: boolean) => {
  // open dialog
  // getFolder
  const fs = storage.localFileSystem;
  // const pluginFolder  = await fs.getPluginFolder();
  // const defaultFolder = await pluginFolder.getEntry("kwik/base-proj/Solar2D") as storage.Folder;

  let bookFolder, doc, doc1, tries = 3, success = false;

  if (reset) {
    bookFolder = await fs.getFolder();
    localStorage.setItem("persistent-project-book-folder", await fs.createPersistentToken(bookFolder));
  } else {
    while (tries > 0) {
      try {
        bookFolder = await fs.getEntryForPersistentToken(localStorage.getItem("persistent-project-book-folder"));
        tries = 0;
        success = true;
      } catch (err) {
        alert("Pick a book folder in Solar2D/App directory");
        bookFolder = await fs.getFolder();
        localStorage.setItem("persistent-project-book-folder", await fs.createPersistentToken(bookFolder));
        tries--;
      }
    }
    if (!success) {
      bookFolder = await fs.getFolder();
      // fail gracefully somehow
    }
  }
  return bookFolder;
}

// const entries = await bookFolder.getEntries();
// const psds = entries.filter(entry=>entry.name.endsWith('.psd'))
// for (const psd of psds) {
//   console.log("Opening", psd.name);
// }
// setPSDs(psds);
// setProjectPath(bookFolder.path);
// //
// // test open&close
// try{
//   const psd = await bookFolder.getEntry(psds[0].name)
//   await executeAsModal(async()=>{
//     doc = await app.open(psd);
//     doc.closeWithoutSaving();
//   },{ "commandName": "Opening..." })
//   //doc1 = await app.open(psds[1]);
//   //
//   //doc1.closeWithoutSaving()
// }catch(e){
//   console.log(e)
// }


// cp kwik
//    user choose KwikShelf structure or single structre
//
// new psd
// add the project to the list
// createPersistentToken(entry)
