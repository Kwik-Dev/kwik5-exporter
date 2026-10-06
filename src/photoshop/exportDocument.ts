import { action, core, app} from 'photoshop';
import { storage } from 'uxp';
import {getFolder, isFile, isFolder, isUpdated} from '../utils/storage'
//import { PNGMethod } from 'photoshop/dom/Constants';
import { PNGSaveOptions } from 'photoshop/dom/Objects';

const fs = storage.localFileSystem;

// https://forums.creativeclouddeveloper.com/t/using-batchplay-to-save-a-png-in-api-2/4831

// https://forums.creativeclouddeveloper.com/t/saving-a-png-file-with-uxp/3698

// https://forums.creativeclouddeveloper.com/t/conditional-batchplay-values/3019/13

export const exportDocumentAsPng = async (bookFolder:any): Promise<string> => {
  console.log("exportDocumentAsPng");
  const assetRoot = await getFolder('assets', bookFolder);
  const imagesRoot = await getFolder('thumbnails', assetRoot);
  const doc = app.activeDocument;
  const docName = doc.name.replace(".psd",".png");


  console.log("", imagesRoot.nativePath, docName)
  const file = await imagesRoot.createFile(docName, {overwrite: true});
  const path = file.nativePath


  /*
  await core.executeAsModal(async () =>{
    const pngOptions = {
      _obj: "exportOptionsSaveForWeb",
      format: {
        _enum: "format",
        _value: "PNG"
      },
      PNG8: false,
      quality: 100,
      includeProfile: false,
      interlaced: false,
      optimized: true
    };

    const exportCommand = {
      _obj: "export",
      _target: [
        {
          _ref: "document",
          _enum: "ordinal",
          _value: "targetEnum"
        }
      ],
      in: {
        _path: path ,//"/path/to/output/file.png",
        _kind: "local"
      },
      exportAs: pngOptions,
      options: {
        _obj: "PDFSaveOptions",
        _value: null
      }
    };

    await action.batchPlay([exportCommand], { modalBehavior: 'execute', synchronousExecution:false });

  },{ commandName: `Export Document As PNG` })
  */


  //await doc.resizeImage(1920/10, 1280/10);


  await core.executeAsModal(
    async () => {
      try {
       const file = await imagesRoot.createFile(docName, {overwrite: true});
        await doc.saveAs.png(file);
        await doc.closeWithoutSaving();
      } catch (e) {
        core.showAlert(e.message);
        console.log(e);
      }
    },
    { commandName: `Export Document As PNG` }
  );


  /*
  const saveFile = await imagesRoot.createFile(docName, {overwrite: true});
  const option:PNGSaveOptions = new PNGSaveOptions()
  // {
  //   "method": PNGMethod.QUICK,
  //   "compression": 6,
  //   "interlaced": false,
  //   "typename":"PNGSaveOptions"
  // }

  await core.executeAsModal(
    async () => {
      await doc.saveAs.png(saveFile, option, true);
    },
    { commandName: `Export Document As PNG` }
  );
*/


  // You need to assign a token before saving.
  /*
  const file = await imagesRoot.createFile(docName, {overwrite: true});
  const saveFileToken = await fs.createSessionToken(file);
  // console.log("", saveFileToken)

  //const tempFolder = await storage.localFileSystem.getTemporaryFolder();
  //const path = (file!=null)?file.nativePath:tempFolder.nativePath;

  await core.executeAsModal(
    async () => {
      const savePNG  =       {
        "_obj": "save",
        "as": {
          "_obj": "PNGFormat",
          "method": {
            "_enum": "PNGMethod",
            "_value": "quick"
          },
          "PNGInterlaceType": {
            "_enum": "PNGInterlaceType",
            "_value": "PNGInterlaceNone"
          },
          "PNGFilter": {
            "_enum": "PNGFilter",
            "_value": "PNGFilterAdaptive"
          },
          "compression": 6
        },
        "in": {
          "_path": saveFileToken,
          "_kind": "local"
        },
        "saveStage": {
          "_enum": "saveStageType",
          "_value": "saveBegin"
        },
        "_isCommand": false,
        "_options": {
          "dialogOptions": "dontDisplay"
        }
      }

      await action.batchPlay([savePNG], { modalBehavior: 'execute', synchronousExecution:false });
    },
    { commandName: `Export Document As PNG` }
  );
  */
  return 'Done';
};

