import { storage } from 'uxp';
import {alert, showToast} from "../photoshop/scripts";
// import Spectrum, { ActionButton } from 'react-uxp-spectrum';
// import StyledComponents from "../components/StyledComponents";

const app = require("photoshop").app;
const executeAsModal = require("photoshop").core.executeAsModal;

export const selectProjectFolderHandler = async(reset?:boolean): Promise<any>  =>{
  // open dialog
  // getFolder
  const fs = storage.localFileSystem;
  // const pluginFolder  = await fs.getPluginFolder();
  // const defaultFolder = await pluginFolder.getEntry("kwik/base-proj/Solar2D") as storage.Folder;

  let projectFolder, doc, doc1, tries = 3, success = false;

  if (reset){
    projectFolder = await fs.getFolder();
    localStorage.setItem("persistent-project-folder", await fs.createPersistentToken(projectFolder));
  }else{
    while (tries > 0) {
        try {
            projectFolder = await fs.getEntryForPersistentToken(localStorage.getItem("persistent-project-folder"));
            tries = 0;
            success = true;
        } catch (err) {
            alert("Please Select Project Root Folder");
            projectFolder = await fs.getFolder();
            localStorage.setItem("persistent-project-folder", await fs.createPersistentToken(projectFolder));
            tries--;
        }
    }
    if (!success) {
      alert("Please Select Project Root Folder");
      projectFolder = await fs.getFolder();
      // localStorage.setItem("persistent-project-folder", await fs.createPersistentToken(projectFolder));
    }

  }
  return projectFolder
}
