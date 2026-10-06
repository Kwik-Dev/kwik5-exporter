import { storage } from 'uxp';
import { app, constants } from 'photoshop'
import * as colorCode from "../photoshop/colorCode";
import * as selectLayers from "../photoshop/selectLayer";

import {getImageFolders} from '../utils/assetParser'
import { getFolder } from '../utils/storage';

const getParent = (element) =>{
  let parentPath = ""
  if (element.parent != null) {
    const path = getParent(element.parent);
    if (path.length > 0){
      parentPath = element.parent.name + "." + path
    }else{
      parentPath = element.parent.name
    }
  }
  return parentPath
}

export const unmergeHandler = async (props) => {
  // console.log("unmerge groups")

  const docName = app.activeDocument.name.replace(".psd","")
  const assetsFolder = await getFolder("assets", props.bookFolder)
  const imagesFolder = await getFolder("images", assetsFolder)
  const pageFolder   = await getFolder(docName, imagesFolder)
  //
  const componentsFolder = await getFolder("components", props.bookFolder)
  const pageComponentFolder  = await getFolder(docName, componentsFolder)
  const layersFolder = await getFolder("layers", pageComponentFolder)
    //
  const imageMap = await getImageFolders(pageFolder)

  const layers = app.activeDocument.activeLayers;
  let ret = []
  for (const layer of layers){
    if (layer.kind == constants.LayerKind.GROUP){
      const obj = imageMap.get(layer.name);
      if (obj == null){
        // console.log("@", layer.name, layer.id);
        const parentPath = getParent(layer);
        ret.push({name:layer.name, id:layer.id, key:ret.length, parent:parentPath, isNew:true, selected:false})
        // color code
        // console.log("",layer.layers.length)
        await colorCode.setColorCodeByID([layer], "none");
        await colorCode.setColorCodeByID(layer.layers, "grain");
      }
    }
  }
  // console.log("imageMap length", imageMap.size)
  imageMap.forEach((value, key) => {
    ret.push({name:key, key:ret.length, parent:value.parent, selected:false})
  });

  // console.log(ret)
  props.setGroups(ret)
  //
  // create foldes under App/book/assets/images/bookX/
  /*
  {
    "name": "SubA", "key": 0, "parent": "GroupA", "isNew": true
  }
  */
  //
  const newFolders = ret.filter(element=>element.isNew)
  for (let folder of newFolders){
    if (folder.parent.length > 0){
      const paths = folder.parent.split(".")
      let lastFolder = await getFolder(paths[0], pageFolder)
      for (var i=0;i<paths.length-1;i++){
          const folderName = paths[i+1]
          const parentFolder = paths[i]
          lastFolder = await getFolder(folderName, parentFolder)
      }
      await getFolder(folder.name, lastFolder)
    }else{
      await getFolder(folder.name, pageFolder)
    }
  }
  // create foldes under App/bookX/
  for (let folder of newFolders){
    if (folder.parent.length > 0){
      const paths = folder.parent.split(".")
      let lastFolder = await getFolder(paths[0], layersFolder)
      for (var i=0;i<paths.length-1;i++){
          const folderName = paths[i+1]
          const parentFolder = paths[i]
          lastFolder = await getFolder(folderName, parentFolder)
      }
      await getFolder(folder.name, lastFolder)
    }else{
      await getFolder(folder.name, layersFolder)
    }
  }

}

export const unmergeCancelHandler = async (props) => {
  // console.log("unmerge cancel", props)
  const docName = app.activeDocument.name.replace(".psd","")
  const assetsFolder = await getFolder("assets", props.bookFolder)
  const imagesFolder = await getFolder("images", assetsFolder)
  const pageFolder   = await getFolder(docName, imagesFolder)
  //
  const componentsFolder = await getFolder("components", props.bookFolder)
  const pageComponentFolder  = await getFolder(docName, componentsFolder)
  const layersFolder = await getFolder("layers", pageComponentFolder)
  //
  const deleteGroups = props.groups.filter(element=>element.selected)
  // console.log("delete groups length", deleteGroups.length)
  // foldes under App/bookX/assets/images/
  for (let folder of deleteGroups){
    let targetFolder
    if (folder.parent.length > 0){
      const paths = folder.parent.split(".")
      let lastFolder = await getFolder(paths[0], pageFolder)
      for (var i=0;i<paths.length-1;i++){
          const folderName = paths[i+1]
          const parentFolder = paths[i]
          lastFolder = await getFolder(folderName, parentFolder)
      }
      targetFolder = await getFolder(folder.name, lastFolder)
    }else{
      targetFolder = await getFolder(folder.name, pageFolder)
    }

    let entries = await targetFolder.getEntries()
    for (let entry of entries){
      await entry.delete()
    }
    // console.log("@", folder.id, folder.name);
    await targetFolder.delete()
  }

  // delete foldes under App/bookX/components/layers
  for (let folder of deleteGroups){
    let targetFolder
    if (folder.parent.length > 0){
      const paths = folder.parent.split(".")
      let lastFolder = await getFolder(paths[0], layersFolder)
      for (var i=0;i<paths.length-1;i++){
          const folderName = paths[i+1]
          const parentFolder = paths[i]
          lastFolder = await getFolder(folderName, parentFolder)
      }
      targetFolder = await getFolder(folder.name, lastFolder)
    }else{
      targetFolder = await getFolder(folder.name, layersFolder)
    }
    let entries = await targetFolder.getEntries()
    for (let entry of entries){
      await entry.delete()
    }
    await targetFolder.delete()
  }
  //
  const targets = deleteGroups.map(entry=>entry.parent.length>0?entry.parent +"." + entry.name:entry.name)
  // console.log(targets);
  const layers = await selectLayers.getLayerGroupsByName(targets);
  // console.log(layers);
  for (const layer of layers){
    // console.log(layer.layers)
    await colorCode.setColorCodeByID(layer.layers, "none");
  }
  //
  const updated = props.groups.filter(element=>element.selected !=true)
  props.setGroups(updated)
}

export const loadUnmergedGroups = async(bookFolder, setGroups) =>{
  const docName = app.activeDocument.name.replace(".psd","")
  const assetsFolder = await getFolder("assets", bookFolder)
  const imagesFolder = await getFolder("images", assetsFolder)
  const pageFolder   = await getFolder(docName, imagesFolder)
  // console.log("loadUnmergedGroups", docName, assetsFolder, imagesFolder, pageFolder);
  const imageMap = await getImageFolders(pageFolder)
  let ret = []
  imageMap.forEach((value, key) => {
    ret.push({name:key, key:ret.length, parent:value.parent, selected:false})
  });
  // console.log("loadUnmergedGroups", ret)
  setGroups(ret);
}

export const initListener = (bookFolder, setGroups) =>{
  require('photoshop').action.addNotificationListener([
    { event: "select" },
    { event: "open" },
    { event: "close" }
  ], () => {
    if (bookFolder){
      loadUnmergedGroups(bookFolder, setGroups)
    }
  });
}