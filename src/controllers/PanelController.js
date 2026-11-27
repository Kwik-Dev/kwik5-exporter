import React from 'react';
import ReactDOM from "react-dom";
import { startFromPersisted } from "../exporter";
// import { runCLI } from '../tests';

const PanelController = (component, { menuItems = [], invokeMenu = () => {} }) => {
  // console.log(component)
  var root = null,
      attachment = null;

  const controller = {

    create() {
      root = document.createElement("div");
      root.style.height = "100vh";
      root.style.overflow = "auto";
      root.style.padding = "10px 20px";
      ReactDOM.render(component, root);
      console.log("Panel created")
    },

    destroy() {console.log("Panel destroyed") },

    show(  node  ) {
      if (!root) { controller.create() };
      if (!attachment) {
        attachment = node; // the body
        attachment.appendChild(root);
      }
      console.log("Panel shown")
      // Showing the panel is the other moment to resume: this hook runs every
      // time it is shown, including after a reload, and it is the point at which
      // the user expects the thing to work. NOT awaited - these hooks have a
      // 300 ms budget from manifest v5.
      startFromPersisted().catch((e) => console.warn("exporter: cannot resume polling", e));
      //
      // unit testing with jest
      //runCLI();
    },

    hide() {
      if (attachment && root) {
        attachment.removeChild(root);
        attachment = null;
      }
      console.log("Panel hidden")
    },
    menuItems,
    invokeMenu
  };

  return controller;
}

export default PanelController;