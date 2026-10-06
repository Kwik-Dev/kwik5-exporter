import { storage } from 'uxp';
import { app, constants, core, action,  } from 'photoshop';
import { Layer} from 'photoshop/dom/Layer';

import {getFolder, isFile, isFolder, isUpdated, isLayerOutOfBounds} from '../utils/storage'
import { exportLayerAsPng, exportLayerAsPngTest, resettLayer } from '../photoshop/exportLayer';
import {exportPaths} from '../photoshop/exportPaths'

export async function publishImages (bookFolder, selectionOnly) {
  var start = new Date().getTime();

  const docName = app.activeDocument.name.replace(".psd","");
  const docLayers = app.activeDocument.layers;
  const layer: Layer = docLayers[0];

  // setEntry(entry);
  //
  //let token = fs.createSessionToken(entry);
  //setToken(token);
  //
  /// MOVE ///
  const assetRoot = await getFolder('assets', bookFolder);
  const imagesRoot = await getFolder('images', assetRoot);
  const assetFolder = await getFolder(docName, imagesRoot)
  /////////////

  const outModel = [
    'local M = {',
    '  audios = {}, sprites = {}, videos = {}',
    '}',
    'return M',
  ].join('\n');

  try{
    const file = await assetFolder.createFile("model.lua",{overwrite: true});
    await file.write(outModel);
  }catch(e) {
    console.log(e)
  }
  const isSelected =(layer) => {
    if (selectionOnly) {
      return layer.selected ;
    }else{
      return true;
    }
  }

  // Function to check if a layer is a SolidColor layer with an invalid/empty vector path
  function isNonExportableSolidColorLayer(layer) {
    // Check if the layer is a SolidColor layer
    if (layer.kind === constants.LayerKind.SOLIDFILL || layer.kind === "solidColor") {
        console.log(`Checking layer: "${layer.name}"`);
      // Check if the layer has a vector mask
      if (!layer.vectorMask) {
        console.log(`- Layer "${layer.name}" does not have a vector mask.`);
        return true; // No vector mask means it's non-exportable
      }

      const vectorMask = layer.vectorMask;

      // Check if pathPoints property exists
      if (!vectorMask.pathPoints) {
          console.log(`- Layer "${layer.name}" has a vector mask but no path points.`);
          return true;
      }

      const pathPoints = vectorMask.pathPoints;

      // Check if the path is empty or invalid
      if (pathPoints.length === 0) {
          console.log(`- Layer "${layer.name}" has an empty vector path.`);
          return true;
      } else if (pathPoints.length < 3) {
          console.log(`- Layer "${layer.name}" has an invalid vector path (less than 3 points).`);
          return true;
      }
    }
      // Path exists and has enough points - should be exportable
      return false;
  }

  function isNonExportableOutOfBounds(layer) {
    try {
      // Skip layers without bounds
      if (!layer.bounds) {
        console.log(`Layer "${layer.name}" doesn't have bounds property`);
        return false;
      }

      const doc = app.activeDocument;
      const docWidth = doc.width;
      const docHeight = doc.height;
      const bounds = layer.bounds;

      // Check if layer is completely outside the document bounds
      if (bounds.left >= docWidth || bounds.right <= 0 ||
          bounds.top >= docHeight || bounds.bottom <= 0) {
        console.log(`Layer "${layer.name}" is completely outside the canvas (${bounds.left},${bounds.top},${bounds.right},${bounds.bottom})`);
        return true;
      }

      // Check if layer is too far outside canvas (more than 100% of document width/height)
      const layerWidth = bounds.right - bounds.left;
      const layerHeight = bounds.bottom - bounds.top;

      if (bounds.left < -docWidth || bounds.top < -docHeight ||
          bounds.right > docWidth * 2 || bounds.bottom > docHeight * 2) {
        console.log(`Layer "${layer.name}" is too far outside the canvas bounds`);
        return true;
      }

      return false;
    } catch (error) {
      console.log(`Error checking bounds for layer "${layer.name}": ${error.message}`);
      return false; // Default to exportable in case of error
    }
  }

  const exportLayers = async (layers, parentName, imageSuffix: string, assetFolder) => {
    let tmpFolder = await getFolder(imageSuffix + parentName, assetFolder);
    let count = 0;
    for (var i = layers.length-1; i >= 0; i--) {
      const layer = layers[i];
      if (layer.visible && isSelected(layer) && layer.name.indexOf("-") !=0 ){
        if (layer.kind == constants.LayerKind.GROUP && await isFolder(layer.name, assetFolder)){
          const parentFolder = await getFolder(layer.name, assetFolder);
          await exportLayers(layer.layers,layer.name, imageSuffix, parentFolder);
        }else{
          if (isLayerOutOfBounds(app, layer)){
            console.log("Warning layer is out of canvas", layer.name )
          } else if (layer.opacity == 0 ) {
            console.log("Warning layer opacity 0: ", layer.name )

          }else if (isNonExportableSolidColorLayer(layer)) {
            // const vectorMask = layer.vectorMask;
            // const pathPoints = vectorMask.pathPoints;

            // let isClosed = true;
            // for (let i = 0; i < pathPoints.length; i++) {
            //     if (pathPoints[i].kind !== constants.PointKind.CORNERPOINT && pathPoints[i].kind !== constants.PointKind.SMOOTHPOINT) {
            //         isClosed = false;
            //         break;
            //     }
            // }

            // if (isClosed) {
            //     alert(`Layer "${layer.name}" has a closed vector path.`);
            // } else {
            //     alert(`Layer "${layer.name}" has an open vector path.`);
            // }
          // }else if (layer.kind == constants.LayerKind) {
          }else if (isNonExportableOutOfBounds(layer)){

          }else{
            try{
              if (await exportLayerAsPng(layer, tmpFolder.nativePath, imageSuffix) ){
                count = count + 1;
                await isUpdated(count, tmpFolder)
              }
            }catch(e){
              console.log("error publishing", docName, layer.name)
            }
          }
        }
      }
    }
    return count
  }
  //////////
  const resetLayers = async (layers, parentName, imageSuffix: string, assetFolder) => {
    let tmpFolder = await getFolder(imageSuffix + parentName, assetFolder);
    let count = 0;
    //
    for (var i = 0; i < layers.length; i++) {
      const layer = layers[i];
      if (layer.visible && isSelected(layer) && layer.name.indexOf("-") !=0 ){
        if (layer.kind == constants.LayerKind.GROUP && await isFolder(layer.name, assetFolder)){
          const parentFolder = await getFolder(layer.name, assetFolder);
          await resetLayers(layer.layers,layer.name, imageSuffix, parentFolder);
        }else{
          await resettLayer(layer, tmpFolder.nativePath, imageSuffix);
        }
      }
    }
  }

  const cleanupLayers = async (layers, parentName, imageSuffix: string, assetFolder) => {
    // console.log("cleanupLayers", parentName, imageSuffix);
    //
    for (var i = 0; i < layers.length; i++) {
      const layer = layers[i];
      if (layer.visible && isSelected(layer) && layer.name.indexOf("-") !=0 ){
        if (layer.kind == constants.LayerKind.GROUP && await isFolder(layer.name, assetFolder)){
          // clean up if
          let fileName = layer.name;
          if (imageSuffix == '4x' || imageSuffix == '2x') {
            fileName = fileName + "@" + imageSuffix + ".png";
          } else {
            fileName = fileName + ".png";
          }
          if (await isFile(fileName, assetFolder)){
            const file = await assetFolder.getEntry(fileName);
            // console.log("cleanuptLayers delete", fileName);
            await file.delete();
          }else{
            console.log("warning: not found in cleanup Layers")
          }
          const parentFolder = await getFolder(layer.name, assetFolder);
          await cleanupLayers(layer.layers,layer.name, imageSuffix, parentFolder);
        }
      }
    }
  }

  const moveImages = async (layers, parentName, imageSuffix: string, targetFolder) => {
    // console.log("moveImages", parentName, imageSuffix);
    let tmpFolder = await getFolder(imageSuffix + parentName, targetFolder);
    // console.log("", tmpFolder.nativePath);
    //let targetFolder = assetFolder;
    // if (parentName.length > 0 ){
    //   targetFolder = (await assetFolder.getEntry(parentName)) as storage.Folder;
    //   console.log("", targetFolder.nativePath)
    // }
    //
    const currententries = await targetFolder.getEntries();
    let files = currententries.filter(entry => entry.isFile);
    const before = files.length;
    //
    const entries = await tmpFolder.getEntries();
    let count = 0;
    for (var i = 0; i < layers.length; i++) {
      const layer = layers[i];
      // console.log("------------")
      // console.log("", layer.name, layer.kind)
      if (layer.visible && isSelected(layer) && layer.name.indexOf("-") !=0 ){
        if (layer.kind == constants.LayerKind.GROUP && await isFolder(layer.name, targetFolder)){
          try{
            const parentFolder = await getFolder(layer.name, targetFolder);
            await moveImages(layer.layers,layer.name, imageSuffix, parentFolder);
          }catch(e){
            console.log("Error", e)
          }
        }else{
          const files = entries.filter(entry=>entry.name==(layer.name+".png"));
          if (files.length == 1){
            const someFile = files[0];
            // console.log("", someFile.nativePath);
            try{
              if (imageSuffix!='4x'){
                await resizePNG(someFile,imageSuffix);
              }
              if (imageSuffix == '4x' || imageSuffix == '2x') {
                const newName = someFile.name.replace(".png", "@" + imageSuffix + ".png");
                await someFile.moveTo(targetFolder, { newName: newName, overwrite: true })
              } else {
                await someFile.moveTo(targetFolder, { newName: someFile.name, overwrite: true })
              }
            }catch(e){
              console.log("Error", e)
            }
            count = count + 1
          }else{
            if (isLayerOutOfBounds(app, layer)){
              console.log("Warning layer is out of canvas", layer.name )
            }else{
             // console.log("Duplicated names in Layers", layer.name)
            }
          }
        }
      }
    }
    const isFinished = await isUpdated(count, targetFolder);
    if (isFinished){
      await tmpFolder.delete();
    }else{
      console.log("Not Finished Something wrong")
    }
  }

  // init
  try{
    await cleanupLayers(docLayers, "", '4x', assetFolder);
    await cleanupLayers(docLayers, "", '2x', assetFolder);
    await cleanupLayers(docLayers, "", '1x', assetFolder);
  }catch(e){
    console.log(e)
  }

  //
  await exportLayers(docLayers, "", '4x', assetFolder);
  // 2x, 1x resized, so need to call resetLayers too.
  await exportLayers(docLayers, "", '2x', assetFolder);
  // await resetLayers(docLayers,"", '2x', assetFolder);
  await exportLayers(docLayers, "", '1x', assetFolder);
  // await resetLayers(docLayers,"", '1x', assetFolder);
  //
  await moveImages(docLayers, "", '4x', assetFolder);
  await moveImages(docLayers, "", '2x', assetFolder);
  await moveImages(docLayers, "", '1x', assetFolder);
  //
  // this clears layerSet images exists under images/book if rendering chidlren of layerSet instead.
  try{
    await cleanupLayers(docLayers, "", '4x', assetFolder);
    await cleanupLayers(docLayers, "", '2x', assetFolder);
    await cleanupLayers(docLayers, "", '1x', assetFolder);
  }catch(e){
    console.log(e)
  }

  await exportPaths(app.activeDocument, assetFolder)

  // Some loops and other actions
  var end = new Date().getTime();
  console.log(docName +" " +docLayers.length + " layers are published in ", (end - start)/1000, "sec");

}

////////
export const resizePNG= async (filePath,imageSuffix) =>{
  // Open the PNG document
  try{

    //https://forums.creativeclouddeveloper.com/t/layer-transformation-in-a-for-loop/4524/3
    function transformFactory(widthPercent, heightPercent){
      return {
            _obj: "transform",
            _target: [
                {
                    _ref: "layer",
                    _enum: "ordinal",
                    _value: "targetEnum"
                }
            ],
            freeTransformCenterState: {
                _enum: "quadCenterState",
                _value: "QCSAverage"
            },
            width: {
                _unit: "percentUnit",
                _value: widthPercent
            },
            height: {
                _unit: "percentUnit",
                _value: heightPercent
            },
            interfaceIconFrameDimmed: {
                _enum: "interpolationType",
                _value: "bicubic"
            },
            _options: {
                dialogOptions: "dontDisplay"
            }
        }
  }

    //await selectLayerById(id);
    function selectCommand(id) {
       return 	  {
      _obj: 'select',
      _target: [
        {
        _ref: 'layer',
         _id: id,
        },
      ],
      makeVisible: false,
      layerID: [id],
      _isCommand: false,
    }
  }

  const saveCommand = {
    "_obj":"save", "_options": {"dialogOptions": "dontDisplay"}}

    await core.executeAsModal(
    async () => {

        const doc = await app.open(filePath);
        const layer = app.activeDocument.activeLayers[0];
        const width = app.activeDocument.width;
        const height = app.activeDocument.height;

        if (imageSuffix=='2x'){
          await action.batchPlay([selectCommand(layer.id), transformFactory(50, 50)], { modalBehavior: 'execute'}); //, synchronousExecution:false
          await app.activeDocument.resizeCanvas(width*0.5, height*0.5);

        }else if (imageSuffix=='1x'){
          await action.batchPlay([selectCommand(layer.id), transformFactory(25, 25)], { modalBehavior: 'execute'}); //, synchronousExecution:false
          await app.activeDocument.resizeCanvas(width*0.25, height*0.25);
        }
        await action.batchPlay([saveCommand], { modalBehavior: 'execute'}); //, synchronousExecution:false
        await doc.closeWithoutSaving();

    },
    { commandName: `Resize png ` }
  );

  }catch(e){
    console.log(e)
  }

}

export async function exportLayerTest (bookFolder) {
  try{
    const docName = app.activeDocument.name.replace(".psd","");
    const docLayers = app.activeDocument.layers;
    const layer: Layer = docLayers[0];
    const assetRoot = await getFolder('assets', bookFolder);
    const imagesRoot = await getFolder('images', assetRoot);
    const assetFolder = await getFolder(docName, imagesRoot)
    /////////////
    await exportLayerAsPngTest(layer, assetFolder.nativePath, "");
    alert("OK, export layer is working")
  }catch(e){
    alert("Error, export layer is not working. Restart Photoshop please.")
  }
}

