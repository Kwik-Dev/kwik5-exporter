import { app, constants } from 'photoshop';

const executeAsModal = require("photoshop").core.executeAsModal;

// Function to create safe area guides
export const createSafeAreaGuides = async () => {
  try {
    await executeAsModal(async () => {
      const doc = app.activeDocument;

      // Get document dimensions
      const docWidth = doc.width;
      const docHeight = doc.height;

      // Determine if document is portrait or landscape
      const isPortrait = docHeight > docWidth;

      // Safe area dimensions - swap for portrait
      const baseSafeWidth = 1920;
      const baseSafeHeight = 1280;
      const safeWidth = isPortrait ? baseSafeHeight : baseSafeWidth;
      const safeHeight = isPortrait ? baseSafeWidth : baseSafeHeight;

      // Calculate center point of document
      const centerX = docWidth / 2;
      const centerY = docHeight / 2;

      // Calculate safe area boundaries
      const safeLeft = centerX - (safeWidth / 2);
      const safeRight = centerX + (safeWidth / 2);
      const safeTop = centerY - (safeHeight / 2);
      const safeBottom = centerY + (safeHeight / 2);

      // Clear existing guides (optional)
      doc.guides.removeAll();

      // Add vertical guides (left and right boundaries)
      doc.guides.add(constants.Direction.VERTICAL, safeLeft);
      doc.guides.add(constants.Direction.VERTICAL, safeRight);

      // Add horizontal guides (top and bottom boundaries)
      doc.guides.add(constants.Direction.HORIZONTAL, safeTop);
      doc.guides.add(constants.Direction.HORIZONTAL, safeBottom);

      // Optional: Add center guides
      doc.guides.add(constants.Direction.VERTICAL, centerX);
      doc.guides.add(constants.Direction.HORIZONTAL, centerY);

      console.log(`Safe area guides created: ${safeWidth}x${safeHeight} (${isPortrait ? 'Portrait' : 'Landscape'}) centered on ${docWidth}x${docHeight} document`);

    }, { "commandName": "Create Safe Area Guides" });
  } catch (error) {
    console.error("Error creating safe area guides:", error);
  }
};

// Function to create a visual safe area rectangle layer
export const createSafeAreaLayer = async () => {
  try {
    await executeAsModal(async () => {
      const doc = app.activeDocument;

      // Get document dimensions
      const docWidth = doc.width;
      const docHeight = doc.height;

      // Determine if document is portrait or landscape
      const isPortrait = docHeight > docWidth;

      // Safe area dimensions - swap for portrait
      const baseSafeWidth = 1920;
      const baseSafeHeight = 1280;
      const safeWidth = isPortrait ? baseSafeHeight : baseSafeWidth;
      const safeHeight = isPortrait ? baseSafeWidth : baseSafeHeight;

      // Calculate center point and boundaries
      const centerX = docWidth / 2;
      const centerY = docHeight / 2;
      const safeLeft = centerX - (safeWidth / 2);
      const safeTop = centerY - (safeHeight / 2);

      // Create a new layer for safe area
      const safeAreaLayer = await doc.layers.add();
      safeAreaLayer.name = `Safe Area ${safeWidth}x${safeHeight} ${isPortrait ? 'Portrait' : 'Landscape'}`;

      // Create guides for visual reference
      doc.guides.add(constants.Direction.VERTICAL, safeLeft);
      doc.guides.add(constants.Direction.VERTICAL, safeLeft + safeWidth);
      doc.guides.add(constants.Direction.HORIZONTAL, safeTop);
      doc.guides.add(constants.Direction.HORIZONTAL, safeTop + safeHeight);

      console.log(`Safe area layer created: ${safeWidth}x${safeHeight} (${isPortrait ? 'Portrait' : 'Landscape'}) centered on ${docWidth}x${docHeight} document`);

    }, { "commandName": "Create Safe Area Layer" });
  } catch (error) {
    console.error("Error creating safe area layer:", error);
  }
};