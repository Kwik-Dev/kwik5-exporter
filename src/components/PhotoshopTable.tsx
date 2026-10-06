import React, { useState, useEffect, useRef } from 'react';
import { storage } from 'uxp';
import { Button } from 'react-uxp-spectrum';
import { useDnDSort, DnDRef} from "./useDndSort";
import { app } from 'photoshop'
import { unmergeHandler, unmergeCancelHandler, initListener as groupsInit, loadUnmergedGroups } from '../commands/groupsHandler'

const executeAsModal = require("photoshop").core.executeAsModal;

import '../style.css';

export interface psdProps {
  files:any;
  psdFolder:storage.Folder;
  // selections:any;
  setSelections:any;
  setFiles:any;
  selected:boolean;
  projectFolder :string;
  bookFolder: any;
  setGroups:any;
}


type Style<T extends HTMLElement> = React.HTMLAttributes<T>["style"];

const bodyStyle: Style<HTMLDivElement> = {
  height: "100vh",
  display: "flex",
  overflow: "hidden",
  alignItems: "center",
  justifyContent: "center"
};

const containerStyle: Style<HTMLDivElement> = {
  display: "flex",
  flexWrap: "wrap",
  justifyContent: "space-between",
  width: "100%",
  maxWidth: "350px",
  maxHeight: "500px"
};

const imageCardStyle: Style<HTMLDivElement> = {
  cursor: "grab",
  userSelect: "none",
  width: "100px",
  height: "130px",
  overflow: "hidden",
  borderRadius: "5px",
  margin: 3
};

export const PhotoshopTable: React.FC<psdProps> =(props:psdProps)=> {
  //
  // https://forums.creativeclouddeveloper.com/t/bug-disabled-in-select-option-does-not-work/2270/5
  // https://codereview.stackexchange.com/questions/242077/parsing-numbers-and-ranges-from-a-string-in-javascript
  // https://www.npmjs.com/package/parse-numeric-range
  //
  //
  // selections [{psd=item, alias=alias}]
  //
  // change order by drag & drop
  // save the ordered list to a json file
  //


  let timer;
  let delay = 200;
  let prevent = false;

  const doClickAction = (event, idx, psdFolder) => {
    console.log('Single click');
    state.dndItems[idx].selected  = !state.dndItems[idx].selected;
    props.setSelections(state.dndItems);
  }

  const doDoubleClickAction = async (event, idx, psdFolder, bookFolder, setGroups) => {
    console.log('Double Click')
    //
    // open .psd
    try{
      const item = dnds[idx]
      const psd = await psdFolder.getEntry(item.value)
      await executeAsModal(async()=>{
        const doc = await app.open(psd);
      },{ "commandName": "Opening..." })

    loadUnmergedGroups(bookFolder, setGroups)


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

  //https://zenn.dev/uttk/articles/b90454baec68c8

  console.log("psdTable props.files.length", props.files.length);


  const list:string[] = [];
  const [itemsSorted, setItems] = useState([]);
  const [dnds, setDnDs] = useState([]);

  // props.files.map(item=>list.push(item.name))
  // const dnds = useDnDSort(list, setItems);
  // setDnDs(ret)

  // 状態をrefで管理する
  const state = useRef<DnDRef<any>>({
    dndItems: [],
    keys: new Map(),
    dragElement: null,
    canCheckHovered: true,
    pointerPosition: { x: 0, y: 0 }
  }).current;

  useEffect(() => {
    props.files.map(item=>list.push(item.name))
    const ret = useDnDSort(list, setDnDs, props.setFiles, state);
    setDnDs(ret);
    //const selections = dnds.map((item, idx)=>{return {name: item.value, selected:false}});
    props.setSelections(state.dndItems);
  }, [props.files, props.selected]);

  console.log(list, dnds);


  //class="scrollable"

  return (
    <>
      <sp-heading size="XXS">{props.psdFolder?props.psdFolder.nativePath.replace(props.projectFolder,""):""}</sp-heading>
      <sp-menu multiple slot="options" style={{'width':'300px', 'overflow-y':'auto', 'height': `${dnds.length * 20}px` }} >
      {dnds.map((item, idx) => (
        <div key={item.key} {...item.events}>
          <sp-menu-item key={idx} selected={props.selected} >
              <div onClick={(event)=>handleClick(event, idx, props.psdFolder)}
                onDoubleClick = {(event)=>handleDoubleClick(event, idx, props.psdFolder, props.bookFolder, props.setGroups)} >
              {idx} {item.value}
              </div>
            </sp-menu-item>
        </div>))}
      </sp-menu>
      {/* <hr/>
      <div style={bodyStyle}>
      <div style={containerStyle}>
        {dnds.map((item) => (
          <div key={item.key} style={imageCardStyle} {...item.events}>
            <h1>
            {item.value}
            </h1>
          </div>
        ))}
      </div>
    </div> */}
    </>
  );
}

export default PhotoshopTable;