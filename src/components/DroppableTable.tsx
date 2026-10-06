import React, { useState, useEffect } from 'react';
import DraggableItem from './DraggableItem';
import DroppableArea from './DroppableArea';

import { app } from 'photoshop'
import { storage } from 'uxp';

import { unmergeHandler, unmergeCancelHandler, initListener as groupsInit, loadUnmergedGroups } from '../commands/groupsHandler'

const executeAsModal = require("photoshop").core.executeAsModal;

import '../style.css';

import { selectPSDHandler,getKwikConfig, selectPSDs, setKwikConfig, setDndSorted } from '../commands/selectPSDHandler';

export interface Props {
  files:any;
  psdFolder:storage.Folder;
  // selections:any;
  setSelections:any;
  setFiles:any;
  selected:boolean;
  projectFolder: any;
  bookFolder: any;
  setGroups:any;
}

const swapElements = (array, index1, index2) => {
  array[index1] = array.splice(index2, 1, array[index1])[0];
};

export const DroppableTable: React.FC<Props> =(props:Props)=> {
  const [draggedItem, setDraggedItem] = useState(null);
  const [swappedItems, setSwappedItems] = useState([]);

  let timer;
  let delay = 200;
  let prevent = false;

  const doClickAction = (event, idx, psdFolder) => {
    console.log('Single click');
    swappedItems[idx].selected = !swappedItems[idx].selected;

    console.log('item.name:', swappedItems[idx].name, 'item.selected:', swappedItems[idx].selected);

    const selections = swappedItems.filter(item=>item.selected);

    props.setSelections(selections)
  }

  const doDoubleClickAction = async (event, idx, psdFolder, bookFolder, setGroups) => {
    console.log('Double Click')
    //
    // open .psd
    try{
      const item = props.files[idx]
      const psd = await psdFolder.getEntry(item.name)
      await executeAsModal(async()=>{
        const doc = await app.open(psd);
      },{ "commandName": "Opening..." })

      loadUnmergedGroups(bookFolder, setGroups)

      // Set selections for the double-clicked item
      swappedItems[idx].selected = true;
      const selections = swappedItems.filter(item=>item.selected);
      props.setSelections(selections);

    }catch(e){
      console.log(e)
    }
  }

  const handleClick = (event, idx, psdFolder) => {
    timer = setTimeout(function() {
      if (!prevent) {
        doClickAction(event, idx, psdFolder);
      }
      prevent = false;
    }, delay);
  }

  const handleDoubleClick = (event, idx, psdFolder, bookFolder, setGroups) =>{
    clearTimeout(timer);
    prevent = true;
    doDoubleClickAction(event, idx, psdFolder, bookFolder, setGroups);
  }

  const handleDragStart = () => {
    setDraggedItem(null); // Reset the dragged item
  };

  const handleDrop = async (from, to) => {
    console.log(from, to)
    let copied = [...swappedItems]
    swapElements(copied, from.idx, to.idx);
    setSwappedItems(copied)
    await setKwikConfig(props.psdFolder, copied, null, props.projectFolder)

  };

  const handleDragOver = (to, from) => {
  };

  useEffect(() => {
    const items = [...props.files];
    items.map(item=>item.selected = props.selected)
    setSwappedItems(items);
  }, [props.files, props.selected]);


  return (
    <>
    <sp-heading size="XXS">{props.psdFolder?props.psdFolder.nativePath.replace(props.projectFolder.nativePath,""):""}</sp-heading>
    <sp-menu multiple slot="options" style={{'width':'300px', 'overflow-y':'auto', 'height': `${swappedItems.length>10?400:swappedItems.length * 40}px` }}>
    {swappedItems.map((item, idx) => (
      <div key={idx}
          onClick={(event)=>handleClick(event, idx, props.psdFolder)}
          onDoubleClick = {(event)=>handleDoubleClick(event, idx, props.psdFolder, props.bookFolder, props.setGroups)}
        >
          <DraggableItem
            item={item.name}
            onDragStart={handleDragStart}
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            selected={props.selected}
            idx = {idx}
          />
      </div>
    ))}
    </sp-menu>
    </>
  );
}

export default DroppableTable;