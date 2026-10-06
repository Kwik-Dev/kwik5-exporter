import photoshop from "photoshop"

const alert = (s) => { return photoshop.app.showAlert(s) }

const confirm = async (s) => { 
  try {
    // Try native browser confirm first
    if (typeof window !== 'undefined' && window.confirm) {
      return window.confirm(s);
    }
  } catch (e) {
    // fallback to photoshop confirm if browser confirm fails
  }
  return photoshop.app.confirm(s);
}

const showAbout = () => {
  alert("Thanks for trying this UXP plugin!")
}

const doAction = async (actionSet, action) => {
  await photoshop.app.actionTree
    .find(({name}) => name === actionSet)
    .actions
    .find(({name}) => name === action)
    .play()
}

let toastCallback = null;

const setToastCallback = (callback) => {
  toastCallback = callback;
}

const showToast = (message, options = {}) => {
  // Try React component callback first
  if (toastCallback && typeof toastCallback === 'function') {
    toastCallback(message, options);
    return;
  }
  
  // Fallback to UXP toast if available
  /*
  if (typeof require !== "undefined") {
    try {
      const uxp = require('uxp');
      if (uxp && uxp.core && typeof uxp.core.showToast === "function") {
        uxp.core.showToast(message, options);
      }
    } catch (e) {
      // fallback or ignore if uxp not available
    }
  }
  */
}

// named export: it allows for other stuff to be added later on
export { doAction, alert, showAbout, showToast, confirm, setToastCallback }