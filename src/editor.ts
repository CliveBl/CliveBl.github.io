import {
  configurationData,
  addMessage,
  handleResponse,
  updateButtons,
  fileModifiedActions,
  clearMessages,
  addFileToList,
  deleteFileFromLocalStorage,
  fileInfoListFromLocalStorage,
  updateFormInLocalStorage,
  getFriendlyName,
  getFriendlyOptions,
  getFriendlyOptionName,
  showProgressOverlay,
  updateProgress,
  hideProgressOverlay,
} from "./index.js";
import { selectedCustomerDataEntryName, isAnonymous, getBasicInfo } from "./authService.js";

import { API_BASE_URL } from "./env.js";
import { createStorageProviderLink } from "./storageProvider.js";
import { debug, is106TypeForm, getElementTitle, isCurrencyField, isExceptionalIntegerField, isFieldValidForTaxYear, dummyName, dummyIdNumber, NO_YEAR } from "./constants.js";
/* ********************************************************** Generic modal ******************************************************************** */

function makeUniqueId() {
  return `field-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

function formatTextArea(key: string, textarea: HTMLTextAreaElement, fieldValue: Value) {
  textarea.className = "field-text-input";
  textarea.readOnly = fieldValue.readonly;
  textarea.dir = "auto";
  textarea.style.unicodeBidi = "plaintext";
  textarea.maxLength = 100;
  textarea.placeholder = getFriendlyName(key);
  textarea.value = fieldValue.value ? String(fieldValue.value) : "";
  textarea.title = textarea.value;
  textarea.rows = 1;
  if (textarea.value) {
    textarea.classList.add("value");
  }

  const fitText = () => {
    // Nothing to measure while detached or hidden (e.g. a collapsed accordion)
    if (!textarea.isConnected || textarea.offsetParent === null) return;
    textarea.style.height = "auto";
    const borders = textarea.offsetHeight - textarea.clientHeight;
    textarea.style.height = `${textarea.scrollHeight + borders}px`;
  };
  fitText();
  textarea.oninput = fitText;
  // Re-fit once the element is attached and visible, and when its width changes
  new ResizeObserver(() => {
    if (textarea.isConnected) fitText();
  }).observe(textarea);
}

const excludedHeaderFields = ["organizationName", "clientIdentificationNumber", "clientName", "documentType", "type", "fileId", "matchTag", "fieldTypes", "storageProviderID", "storageProviderAdditionalInfo"];
const readOnlyFields = ["fileName", "reasonText"];
const addFieldsText: string = "הצג כל השדות";
const removeFieldsText: string = "הצג שדות שיש ערכים בלבד";
const documentNoteTitle: string =
  "המסמך נקרא באמצעות בינה מלאכותית. יש לבדוק את נכונות השדות מול המסמך המקורי. ייתכן שחלק מהשדות חסרים, נוספו או מכילים ערכים שגויים. לאחר הבדיקה והתיקון ניתן למחוק את ההערה.";
const MAX_INTEGER_LENGTH = 10;
// If there are up to this number of fields then show them by default without requiring the user to click "show all fields"
const MAX_SHOW_FIELDS_COUNT = 4;
const READ_ONLY_FIELD_PREFIX: string = "ro_";
const GENERIC_ONLY_FIELD_PREFIX: string = "go_";
// Template map years: template name
const template867YearsMap = {
  2018: "template_867_2022",
  2019: "template_867_2022",
  2020: "template_867_2022",
  2021: "template_867_2022",
  2022: "template_867_2022",
  2023: "template_867_2022",
  2024: "template_867_2022",
  2025: "template_867_2022",
  2026: "template_867_2022",
  2027: "template_867_2022",
  2028: "template_867_2022",
  2029: "template_867_2022",
  2030: "template_867_2022",
  2031: "template_867_2022",
};
const fetchConfig = {
  mode: "cors" as RequestMode,
};

interface Value {
  type: string;
  value: any;
  currency: string;
  readonly: boolean;
}

const Child = {
  birthDate: "",
  caringForBoolean: true,
  noSecondParentBoolean: false,
  requestDelayOfPointsBoolean: false,
  requestUsePointsFromLastYearBoolean: false,
};

const Generic867Item = {
  field867Type: "NONE",
  value: "0.00",
  explanationText: "",
};
const Generic106Item = {
  field106Type: "NONE",
  value: "0.00",
  explanationText: "",
};
const DistributionItem = {
  distributiontaxYear: "",
  distributionValue: "0.00",
  prepaidTax: "0.00",
};

const collectionNamesSet = new Set(["fields", "genericFields", "children", "distributions"]);

const saveAllButton = document.getElementById("saveAllButton") as HTMLButtonElement;

function setFormActionButtonState(button: HTMLButtonElement, enabled: boolean) {
  if (button.classList.contains("form-save-button")) {
    button.setAttribute("aria-disabled", String(!enabled));
  } else {
    button.disabled = !enabled;
  }
}

function getEnabledSaveButtons() {
  return Array.from(document.querySelectorAll(".form-action-button")).filter((button) => {
    const htmlButton = button as HTMLButtonElement;
    return !htmlButton.disabled && htmlButton.getAttribute("aria-disabled") !== "true" && htmlButton.textContent?.includes("שמור");
  }) as HTMLButtonElement[];
}

export function hasUnsavedChanges() {
  return getEnabledSaveButtons().length > 0;
}

export function updateSaveAllButtonState(hasEntries: boolean) {
  if (!saveAllButton) return;
  const canExport = hasEntries || (Array.isArray(globalAllFilesData) && globalAllFilesData.length > 0);
  saveAllButton.disabled = !canExport;
  saveAllButton.setAttribute("aria-disabled", String(!hasEntries || !hasUnsavedChanges()));
}

function clearGenericOnlyIndicator(option: string): string {
  return option.startsWith(GENERIC_ONLY_FIELD_PREFIX) ? option.slice(GENERIC_ONLY_FIELD_PREFIX.length) : option;
}

function hasGenericOnlyIndicator(option: string): boolean {
  return option.startsWith(GENERIC_ONLY_FIELD_PREFIX);
}
function clearReadOnlyIndicator(option: string): string {
  return option.startsWith(READ_ONLY_FIELD_PREFIX) ? option.slice(READ_ONLY_FIELD_PREFIX.length) : option;
}
function hasReadOnlyIndicator(option: string): boolean {
  return option.startsWith(READ_ONLY_FIELD_PREFIX);
}

function getNumericValue(text: string) {
  const numericText = text.replace(/[^\d.-]/g, "");
  const isNegative = numericText.trim().startsWith("-");
  const unsignedText = numericText.replace(/-/g, "");
  return `${isNegative ? "-" : ""}${unsignedText}`;
}
function getCurrencySymbol(text: string) {
  return text.replace(/[\d\.\,-]/g, "");
}

function hasAiIdentificationNote(noteText: unknown): boolean {
  return typeof noteText === "string" && noteText.includes("זיהוי בינה מלאכותית");
}

function redrawDocumentTypeNoteIndicator(accordionContainer: Element, fileData: any) {
  const documentTypeInput = accordionContainer.querySelector('.header-fields-wrapper input[data-field-name="documentType"]') as HTMLInputElement | null;
  const hasNote = hasAiIdentificationNote(fileData.noteText);
  const documentType = String(fileData.documentType ?? "");

  if (documentTypeInput) {
    documentTypeInput.value = `${documentType}${hasNote ? " *" : ""}`;
    if (hasNote) {
      documentTypeInput.dataset.originalValue = documentType;
      documentTypeInput.title = documentNoteTitle;
    } else {
      delete documentTypeInput.dataset.originalValue;
      if (documentType.length > 15) {
        documentTypeInput.title = documentType;
      } else {
        documentTypeInput.removeAttribute("title");
      }
    }
  }

  accordionContainer.querySelector(".accordion-toggle-button")?.classList.toggle("has-ai-identification-note", hasNote);
}

function getDataFromControls(accordionBody: HTMLDivElement, fileData: any) {
  const updatedData = { ...fileData, ...(fileData.fields ? { fields: { ...fileData.fields } } : {}) };

  function normalizeDate(dateValue: string) {
    if (dateValue) {
      const [year, month, day] = dateValue.split("-");
      return `${day}/${month}/${year}`;
    } else {
      return "";
    }
  }

  function getElementValue(element: HTMLElement): string {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      return element.value;
    } else if (element instanceof HTMLSelectElement) {
      return element.value;
    }
    return "";
  }

  function getControlValue(htmlElement: HTMLElement, fieldName: string) {
    if (htmlElement.dataset.originalValue !== undefined) {
      return htmlElement.dataset.originalValue;
    }
    let fieldValue: string = getElementValue(htmlElement);
    if (isCurrencyField(fieldName)) {
      fieldValue = getNumericValue(fieldValue);
      if (!isNaN(parseFloat(fieldValue)) && isFinite(parseFloat(fieldValue))) {
        fieldValue = parseFloat(fieldValue).toFixed(2);
      } else {
        fieldValue = "0.00";
      }
    } else if (fieldName.endsWith("Date")) {
      fieldValue = normalizeDate(getElementValue(htmlElement));
    } else if (fieldName.endsWith("Options")) {
      const radioButtons = htmlElement.querySelectorAll("input[type='radio']");
      for (const radioButton of radioButtons) {
        const rb = radioButton as HTMLInputElement;
        if (rb.checked) {
          fieldValue = rb.value;
          break;
        }
      }
    }
    return fieldValue;
  }

  const formDetails = configurationData?.formTypes.find((form) => form.formType === fileData.type) as { fieldTypes?: string[] } | undefined;

  // Update regular fields
  accordionBody.querySelectorAll("input[data-field-name],textarea[data-field-name],select[data-field-name],div[data-field-name]:not(.item-container input)").forEach((htmlElement: Element) => {
    // Check the ancestors of the htmlElement are not item containers. We update those later.
    const isInItemContainer = htmlElement.closest(".item-container") !== null;
    if (!isInItemContainer) {
      const fieldName = htmlElement.getAttribute("data-field-name") as string;
      const isField = formDetails?.fieldTypes?.find((field) => field === fieldName) !== undefined;
      const fieldValue = getControlValue(htmlElement as HTMLElement, fieldName);
      if (isField && updatedData.fields) {
        updatedData.fields[fieldName] = fieldValue;
      } else if (fieldName in fileData) {
        updatedData[fieldName] = fieldValue;
      }
    }
  });

  // Update header fields
  const headerContainer = accordionBody.closest(".accordion-container")?.querySelector(".header-fields-wrapper");
  if (headerContainer) {
    headerContainer.querySelectorAll("input[data-field-name],textarea[data-field-name]").forEach((htmlElement: Element) => {
      const fieldName = htmlElement.getAttribute("data-field-name") as string;
      let fieldValue = getControlValue(htmlElement as HTMLElement, fieldName);
      updatedData[fieldName] = fieldValue;
    });
  }

  // Update item containers
  const itemTitles: HTMLDivElement[] = Array.from(accordionBody.querySelectorAll(".item-title"));
  for (const itemTitle of itemTitles) {
    const itemArrayName: string = itemTitle.getAttribute("name") || "";
    // Get all item containers with the name attribute matching itemArrayName.
    const itemContainers = Array.from(accordionBody.querySelectorAll(".item-container") as NodeListOf<HTMLElement>).filter((container) => container.getAttribute("name") === itemArrayName);
    updatedData[itemArrayName] = [];
    // Iterate over all item containers and update the item data.
    for (let i = 0; i < itemContainers.length; i++) {
      const container = itemContainers[i];
      const item: any = {};
      const htmlElements: HTMLElement[] = Array.from(container.querySelectorAll("input[data-field-name], textarea[data-field-name], select[data-field-name], div[data-field-name]"));
      // Iterate over all html elements and populate an item with the field names and values from the controls.
      for (const htmlElement of htmlElements) {
        const fieldName = htmlElement.getAttribute("data-field-name") as string;
        // Use the part of the field name after the /
        item[fieldName.split("/")[1]] = getControlValue(htmlElement, fieldName);
      }
      updatedData[itemArrayName].push(item);
    }
  }

  return updatedData;
}

export function editableFileListHasEntries() {
  const expandableArea = document.getElementById("expandableAreaUploadFiles");
  if (!expandableArea) {
    console.error('Element with id "expandableAreaUploadFiles" not found!');
    return false;
  }
  // Query the number of accordionContainer elements in the expandableArea
  const accordionContainers = expandableArea?.querySelectorAll("#expandableAreaUploadFiles #accordionContainer");
  return accordionContainers.length > 0;
}

export function editableGetDocTypes() {
  // Get all accordionContainers and map to their document types
  return Array.from(document.querySelectorAll("#expandableAreaUploadFiles #accordionContainer"))
    .map((div) => div.getAttribute("data-doc-typename"))
    .filter((type): type is string => Boolean(type)); // Remove any null/undefined values
}

export function editableRemoveFileList() {
  const expandableArea = document.getElementById("expandableAreaUploadFiles") as HTMLElement;
  if (expandableArea) {
    expandableArea.innerHTML = "";
  }
  globalAllFilesData = null;
  globalBackupAllFilesData = null;
  globalWithAllFieldsMap.clear();
  updateSaveAllButtonState(false);
}

export function editableOpenFileListEntry(fileName: string, property: string | null, shouldScrollTo = true) {
  // Find the accordion container that contains the file name in its header fields
  const accordionContainers = document.querySelectorAll("#expandableAreaUploadFiles #accordionContainer");

  for (const container of accordionContainers) {
    // Look for either an input or label with data-field-name="fileName"
    const fileNameElement = container.querySelector('input[data-field-name="fileName"], span[data-field-name="fileName"]') as HTMLInputElement | HTMLSpanElement;
    if (fileNameElement && fileNameElement.textContent === fileName) {
      // Find the toggle button (first child of the header)
      const header = container.querySelector("div") as HTMLDivElement; // First div is the header
      const toggleButton = header.querySelector(".accordion-toggle-button") as HTMLButtonElement;
      if (toggleButton) {
        // Find the parent year accordion container and its toggle button
        const yearContainer = container.closest(".date-accordion-container");
        if (yearContainer) {
          const yearToggleButton = yearContainer.querySelector(".date-accordion-toggle-button") as HTMLButtonElement;
          const yearBody = yearContainer.querySelector(".date-accordion-body") as HTMLDivElement;
          // Only open the year accordion if it's currently closed
          if (yearToggleButton && yearBody && yearBody.style.display === "none") {
            yearBody.style.display = "block";
            yearToggleButton.textContent = "-";
          }
        }
        // Only click the toggle button if the accordion is currently closed
        const accordionBody = container.querySelector(".accordian-body") as HTMLDivElement;
        if (accordionBody && accordionBody.style.display === "none") {
          toggleButton.click(); // This will trigger the accordion toggle
        }
        if (property) {
          // Mark the field with the property as error. Search for the field by data. It can also be a radioGroup.
          const field = container.querySelector(`input[data-field-name="${property}"], div[data-field-name="${property}"]`) as HTMLInputElement | HTMLDivElement;
          setFieldError(field, !shouldScrollTo);
        }

        // Scroll the container into view with smooth behavior only if shouldScroll is true
        if (shouldScrollTo) {
          container.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        break;
      }
    }
  }
}

function setFieldError(field: HTMLElement, shouldSelect = false) {
  if (field) {
    field.classList.remove("changed");
    field.classList.add("error");
    // set focus to the field and select the text if it is an input
    if (field instanceof HTMLInputElement && !shouldSelect) {
      field.focus();
      field.select();
    }
  }
}

function setFieldChanged(field: HTMLElement) {
  if (field) {
    field.classList.remove("error");
    field.classList.add("changed");
  } else {
    console.error("Field not found");
  }
}

function setFieldNotChanged(field: HTMLElement) {
  if (field) {
    field.classList.remove("changed");
    field.classList.remove("error");
  }
}

// Returns a json list of forms with updated data.
async function updateForm(fileId: string, payload: any) {
  if (payload.fields) {
    // Remove fields with value "0.00"
    const filteredFields = Object.fromEntries(Object.entries(payload.fields).filter(([_, value]) => value !== "0.00"));
    payload.fields = filteredFields;
    payload.fileId = fileId; // Ensure fileId is included in the payload
    //debug("filtered fields", filteredFields);
  }

  if (isAnonymous()) {
    return validateAndUpdateFormLocalStorage(fileId, payload);
  } else {
    return updateFormAPI(fileId, payload);
  }
}

// Returns a new list with the fileId item updated with the new file data.
function updateFormAllFields(allFilesData: any, fileId: string, fileType: string, newFileData: any, withAllFields: boolean) {
  // Find the formType details
  const formDetails = configurationData.formTypes.find((form) => form.formType === fileType) as { fieldTypes?: string[] };
  if (!formDetails) {
    console.error(`Form type '${fileType}' not found in configuration data.`);
    return;
  }

  //debug(`Found form details for '${fileType}':`, formDetails);

  // Ensure fieldTypes exist before iterating
  if (!formDetails.fieldTypes) {
    console.warn(`No fieldTypes found for '${fileType}'.`);
  }

  // Deep copy existing fields from fileData (excluding the `fields` object)
  const updatedFileData = structuredClone(newFileData);
  //delete existingData.fields; // Ensure we don't mix fields with other properties

  // Initialize fieldsData reference to existing fields from fileData.fields
  const fieldsData = updatedFileData.fields || {};

  if (formDetails.fieldTypes) {
    if (withAllFields) {
      // Fill missing fields from configuration with default values
      formDetails.fieldTypes.forEach((field) => {
        if (!(field in fieldsData)) {
          fieldsData[field] = "0.00"; // Default placeholder value
        }
      });
    } else {
      // Remove any fields with 0 value
      Object.keys(fieldsData).forEach((key) => {
        if (fieldsData[key] === "0.00" || fieldsData[key] === "0") {
          delete fieldsData[key];
        }
      });
    }
  }
  // Create a new list of objects.
  let updatedAllFilesData: any[] = [];
  // Now clone data, (which is an array of file objects), into updatedData item by item.
  allFilesData.forEach((file: any) => {
    if (file.fileId === fileId) {
      updatedAllFilesData.push(updatedFileData);
    } else {
      // Deep clone the file object
      updatedAllFilesData.push(structuredClone(file));
    }
  });
  return updatedAllFilesData;
}

async function updateFormAPI(fileId: string, payload: any) {
  try {
    // Send the POST request
    const response = await fetch(API_BASE_URL + "/updateForm", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify({
        customerDataEntryName: selectedCustomerDataEntryName,
        formAsJSON: payload,
      }),
    });

    if (!(await handleResponse(response, "Failed to update form"))) {
      return;
    }

    // Parse and handle the response
    const responseData = await response.json();
    return responseData;
  } catch (error: any) {
    clearMessages();
    addMessage("שגיאה בעריכת נתונים. " + (error instanceof Error ? error.message : String(error)), "error");
  }
}

async function validateAndUpdateFormLocalStorage(fileId: string, payload: any) {
  try {
    // Send the POST request
    const response = await fetch(API_BASE_URL + "/validateForm", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify({
        customerDataEntryName: selectedCustomerDataEntryName,
        formAsJSON: payload,
      }),
    });

    if (!(await handleResponse(response, "Failed to validate form"))) {
      return;
    }
    const formJson = await response.json();
    updateFormInLocalStorage(fileId, formJson);
    return fileInfoListFromLocalStorage();
  } catch (error: any) {
    clearMessages();
    addMessage("שגיאה בעריכת הקובץ: " + (error instanceof Error ? error.message : String(error)), "error");
  }
}

function clearAllChanged(accordianBody: HTMLDivElement) {
  // Collect all inputs and controls
  const allElements = [
    ...Array.from(accordianBody.querySelectorAll("input[data-field-name], textarea[data-field-name], select[data-field-name], div[data-field-name]")),
    ...Array.from(
      accordianBody.querySelectorAll(
        ".item-container input[data-field-name], .item-container textarea[data-field-name], .item-container select[data-field-name], .item-container div[data-field-name]",
      ),
    ),
    ...(accordianBody
      .closest(".accordion-container")
      ?.querySelector(".header-fields-wrapper")
      ?.querySelectorAll("input[data-field-name], textarea[data-field-name], select[data-field-name], div[data-field-name]") || []),
  ];
  // Clear changed class from all inputs and controls
  allElements.forEach((element) => {
    element.classList.remove("changed");
    element.classList.remove("error");
  });
  // Disable save and cancel actions
  accordianBody.querySelectorAll(".form-action-button").forEach((button) => {
    setFormActionButtonState(button as HTMLButtonElement, false);
  });
  updateSaveAllButtonState(editableFileListHasEntries());
}

export async function displayFileInfoInExpandableArea(allFilesData: any, backupAllFilesData: any, isNewlyUploadedFile = false) {
  // Store global variables for saveAllChanges function
  globalAllFilesData = allFilesData;
  globalBackupAllFilesData = backupAllFilesData;
  globalRenderFields = renderFields;
  globalWithAllFieldsMap.clear();
  updateSaveAllButtonState(allFilesData.length > 0);

  const expandableArea = document.getElementById("expandableAreaUploadFiles") as HTMLDivElement;
  if (!expandableArea) {
    debug('Element with id "expandableAreaUploadFiles" not found!');
    return;
  }

  expandableArea.innerHTML = "";
  expandableArea.style.display = "block";

  // Group files by year
  const filesByYear = new Map<string, any[]>();
  allFilesData.forEach((fileData: any) => {
    // Use taxYear for grouping
    let year = NO_YEAR;
    if (fileData.taxYear && fileData.taxYear.trim() !== "") {
      year = fileData.taxYear;
    }

    // Initialize the year group if it doesn't exist
    if (!filesByYear.has(year)) {
      filesByYear.set(year, []);
    }

    // Check if this file is already in the year group
    const yearGroup = filesByYear.get(year) || [];
    const isDuplicate = yearGroup.some((file) => file.fileId === fileData.fileId);

    // Only add the file if it's not already in the group
    if (!isDuplicate) {
      yearGroup.push(fileData);
      filesByYear.set(year, yearGroup);
    }
  });

  // Sort years in descending order
  const sortedYears = Array.from(filesByYear.keys()).sort((a, b) => {
    if (a === NO_YEAR) return -1;
    if (b === NO_YEAR) return 1;
    return parseInt(b) - parseInt(a);
  });

  // Create year-level accordions
  sortedYears.forEach((year) => {
    const files = filesByYear.get(year) || [];

    // Create year container
    const yearContainer = document.createElement("div") as HTMLDivElement;
    yearContainer.className = "date-accordion-container";

    // Create year header
    const yearHeader = document.createElement("div") as HTMLDivElement;
    yearHeader.className = "date-accordion-header";
    if (files.some((file) => file.type === "FormError")) {
      yearHeader.className += " error";
    }

    // Create year toggle button
    const yearToggleButton = document.createElement("button") as HTMLButtonElement;
    yearToggleButton.type = "button";
    yearToggleButton.textContent = "+";
    yearToggleButton.className = "date-accordion-toggle-button";
    yearHeader.appendChild(yearToggleButton);

    // Create year title
    const yearTitle = document.createElement("span") as HTMLSpanElement;
    yearTitle.textContent = year;
    yearTitle.className = "date-title";

    // Add error icon if year is NO_YEAR
    if (year === NO_YEAR) {
      const errorIcon = document.createElement("span") as HTMLSpanElement;
      errorIcon.textContent = "❌   " + "חשוב לבדוק ולתקן אם יש צורך!";
      errorIcon.className = "year-error-icon";
      errorIcon.title = "שנה לא זוהתה - יש לבדוק את המסמך";
      yearTitle.appendChild(errorIcon);
    }

    yearHeader.appendChild(yearTitle);

    // Create year body
    const yearBody = document.createElement("div") as HTMLDivElement;
    yearBody.className = "date-accordion-body";
    yearBody.style.display = "none";

    // Add toggle functionality
    yearToggleButton.onclick = () => {
      yearBody.style.display = yearBody.style.display === "none" ? "block" : "none";
      yearToggleButton.textContent = yearToggleButton.textContent === "+" ? "-" : "+";
    };

    if (year !== NO_YEAR) {
      displayFileInfoHeader(yearBody, allFilesData);
    }
    const lastFile = allFilesData[allFilesData.length - 1];

    // Add files to year body
    files.forEach((fileData: any) => {
      if (fileData.type === "FormError") {
        // displayFileInfoLineError(headerFieldsContainer, fileData, accordionToggleButton);
        const fileElement = addFileToList(fileData);
        yearBody.appendChild(fileElement);
        // 	accordionContainer.classList.add("error");
        return;
      }
      const accordionContainer = document.createElement("div") as HTMLDivElement;
      accordionContainer.id = "accordionContainer";
      accordionContainer.className = "accordion-container";
      accordionContainer.setAttribute("data-doc-typename", fileData.documentType);
      accordionContainer.setAttribute("data-file-id", fileData.fileId);

      const accordianheader = document.createElement("div") as HTMLDivElement;
      accordianheader.className = "accordion-header";

      // Initially Hidden
      const accordianBody = document.createElement("div") as HTMLDivElement;
      accordianBody.className = "accordian-body";
      accordianBody.style.display = "none";

      const accordionToggleButton = document.createElement("button") as HTMLButtonElement;
      accordionToggleButton.type = "button";
      accordionToggleButton.className = "accordion-toggle-button";

      displayFileInfoPlusMinusButton(accordianBody, accordionToggleButton);
      accordianheader.appendChild(accordionToggleButton);
      // Header Fields
      const headerFieldsContainer = document.createElement("div") as HTMLDivElement;
      headerFieldsContainer.style.display = "flex";

      displayFileInfoLine(accordianBody, headerFieldsContainer, fileData);

      accordianheader.appendChild(headerFieldsContainer);

      // Delete Button
      const editorDeleteButton = document.createElement("button") as HTMLButtonElement;

      displayFileInfoDeleteButton(editorDeleteButton, fileData, accordionContainer);

      accordianheader.appendChild(editorDeleteButton);

      accordionContainer.appendChild(accordianheader);
      redrawDocumentTypeNoteIndicator(accordionContainer, fileData);

      function toggleFieldsView(toggleLink: HTMLAnchorElement) {
        // Get desired state.
        const showAllFields: boolean = toggleLink.textContent === addFieldsText;
        // Perform the toggle by changing the text content of the toggle link.
        if (showAllFields) {
          toggleLink.textContent = removeFieldsText;
        } else {
          toggleLink.textContent = addFieldsText;
        }

        // Store the withAllFields value for this file for use in saveAllChanges
        globalWithAllFieldsMap.set(fileData.fileId, showAllFields);

        // Render the new form with the data from the controls of the current form.
        const updatedData = updateFormAllFields(allFilesData, fileData.fileId, fileData.type, getDataFromControls(accordianBody, fileData), showAllFields);
        if (updatedData) {
          // Find the form in the allFilesData array.
          const formIndex = updatedData.findIndex((form: any) => form.fileId === fileData.fileId);
          if (formIndex !== -1) {
            // Render the new form with the data from the controls of the current form.
            renderFields(updatedData[formIndex], accordianBody, showAllFields);
          }
          //fileModifiedActions(editableFileListHasEntries());
        }
      }

      function handleToggleClick(e: Event) {
        e.preventDefault(); // Prevent scrolling to the top of the page
        const toggleLink = e.currentTarget as HTMLAnchorElement;
        toggleFieldsView(toggleLink);
      }

      let showAllVFields: boolean = false;
      // For a form with variable fields we show a toggle link for displaying all fields
      if (fileData.fields && configurationData) {
        // If the configuration data shows that the form has less than five variable field types we will show
        // them all. Also if it is a new upload (which is the last file in the list) that has fields we show all variable fields.
        const formType = configurationData.formTypes.find((form) => form.formType === fileData.type);
        showAllVFields = (isNewlyUploadedFile && fileData.fileId === lastFile.fileId) || (formType?.fieldTypes ? formType.fieldTypes.length <= MAX_SHOW_FIELDS_COUNT : false);

        const toggleLinkContainer: HTMLDivElement = document.createElement("div") as HTMLDivElement;
        toggleLinkContainer.className = "fields-toggle";
        const fieldsToggleLink: HTMLAnchorElement = document.createElement("a") as HTMLAnchorElement;
        fieldsToggleLink.className = "fields-toggle-link";
        fieldsToggleLink.textContent = addFieldsText;
        fieldsToggleLink.href = "#";
        fieldsToggleLink.addEventListener("click", handleToggleClick);
        toggleLinkContainer.appendChild(fieldsToggleLink);
        accordianBody.appendChild(toggleLinkContainer);
        // For a new upload that has fields we show all variable fields.
        if (showAllVFields) {
          // Store the withAllFields value for this file for use in saveAllChanges
          globalWithAllFieldsMap.set(fileData.fileId, true);
          // This will render, so skip it later to avoid doing it twice.
          toggleFieldsView(fieldsToggleLink);
        }
      }
      if (!showAllVFields) {
        // For a form without variable fields or showAllFields is false. If showAllFields is true and it is
        // the last file in the year (probaly a new upload), we render the fields.
        const withAllFields = isNewlyUploadedFile && fileData.fileId === lastFile.fileId;
        // Store the withAllFields value for this file for use in saveAllChanges
        globalWithAllFieldsMap.set(fileData.fileId, withAllFields);
        renderFields(fileData, accordianBody, withAllFields);
      }
      accordionContainer.appendChild(accordianBody);
      yearBody.appendChild(accordionContainer);
    });

    yearContainer.appendChild(yearHeader);
    yearContainer.appendChild(yearBody);
    expandableArea.appendChild(yearContainer);

    // Only expand if this is a new upload and it's the year of the last uploaded file
    if (isNewlyUploadedFile) {
      const lastFile = allFilesData[allFilesData.length - 1];

      if (lastFile) {
        // For FormError files, only expand the NO_YEAR accordion
        if (lastFile.type === "FormError" && year === NO_YEAR) {
          yearBody.style.display = "block";
          yearToggleButton.textContent = "-";
        }
        // For normal files, expand the matching year accordion
        else if (lastFile.type !== "FormError" && lastFile.taxYear === year) {
          yearBody.style.display = "block";
          yearToggleButton.textContent = "-";
        }
      }
    }
  });

  function formatCurrencyWithSymbol(value: number, currency: string) {
    const isNegative = value < 0;
    let parts = Math.abs(value).toFixed(2).split(".");
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ","); // Add commas for thousands
    if (isNegative && currency === "ILS") return `-\u20AA${parts.join(".")}`;
    if (currency === "ILS") return `₪${parts.join(".")}`;
    else return `${isNegative ? "-" : ""}${currency}${parts.join(".")}`;
  }

  function currencyEventListener(input: HTMLInputElement) {
    let rawValue = getNumericValue(input.value);
    const isNegative = rawValue.startsWith("-");
    rawValue = rawValue.replace(/-/g, "");

    if (rawValue.split(".").length > 2) {
      rawValue = rawValue.substring(0, rawValue.lastIndexOf("."));
    }

    let parts = rawValue.split(".");

    // Restrict max 10 digits before decimal
    if (parts[0].length > 10) {
      parts[0] = parts[0].slice(0, 10);
    }
    // Restrict max 2 digits after decimal
    if (parts[1] && parts[1].length > 2) {
      parts[1] = parts[1].slice(0, 2);
    }

    input.value = `${isNegative ? "-" : ""}${parts.join(".")}`;
  }

  function enableFormActionButtons(accordianBody: HTMLDivElement) {
    const actionButtons = accordianBody.querySelectorAll(".form-action-button");
    const buttonsArray: HTMLButtonElement[] = Array.from(actionButtons) as HTMLButtonElement[];
    buttonsArray.forEach((button: HTMLButtonElement) => {
      setFormActionButtonState(button, true);
    });
    updateSaveAllButtonState(true);
  }

  function isDateFormatValid(dateString: string): boolean {
    const parsedDate = new Date(dateString);

    // Check if the date is a valid date
    return !isNaN(parsedDate.getTime());
  }

  function isDateValid(dateString: string): boolean {
    const parsedDate = new Date(dateString);

    const currentDate = new Date();
    // Normalize current date to start of day for comparison
    currentDate.setHours(0, 0, 0, 0);

    // Normalize parsed date to start of day for comparison
    parsedDate.setHours(0, 0, 0, 0);

    // Check that it is not more than the current date (i.e., not in the future)
    if (parsedDate > currentDate) {
      return false;
    }

    // Check that it is not more than 100 years old
    const hundredYearsAgo = new Date();
    hundredYearsAgo.setFullYear(currentDate.getFullYear() - 100);
    // Normalize hundredYearsAgo to start of day for comparison
    hundredYearsAgo.setHours(0, 0, 0, 0);

    if (parsedDate < hundredYearsAgo) {
      return false;
    }

    return true;
  }

  function formatInput(key: string, input: HTMLInputElement, fieldValue: Value) {
    if (fieldValue.readonly) {
      input.readOnly = true;
    }
    if (key.endsWith("Name")) {
      if (!input.className) input.className = "field-text-input";
      input.type = "text";
      input.maxLength = 30;
      input.placeholder = getFriendlyName(key);
      if (key.endsWith("clientName")) {
        input.value = dummyName(fieldValue.value);
      } else {
        input.value = fieldValue.value;
      }
    } else if (key.endsWith("Text")) {
      input.className = "field-text-input";
      input.type = "text";
      input.maxLength = 100;
      input.placeholder = getFriendlyName(key);
      if (fieldValue.value) {
        // Convert newline to backslash for display in the input field
        const formattedValue: string = fieldValue.value.replace(/\n/g, "\\");
        input.value = formattedValue;
        input.title = formattedValue;
        input.classList.add("value");
      }
    } else if (key.endsWith("IdentificationNumber")) {
      // Format is ddddddddd or ddddddddd+ddddddddd
      input.type = "text";
      input.title = "תעודת זהות חוקי או שתים מופדים ב '+'";
      input.maxLength = 19;
      input.pattern = "^\\d{9}(\\+\\d{9})?$";
      input.inputMode = "text";
      input.value = dummyIdNumber(fieldValue.value);
      input.placeholder = getFriendlyName(key);
      input.oninput = () => {
        let value = input.value.replace(/[^0-9+]/g, "");
        const hasPlus = value.includes("+");
        const parts = value.split("+", 2);
        const first = (parts[0] ?? "").replace(/\D/g, "").slice(0, 9);
        const secondClean = (parts[1] ?? "").replace(/\D/g, "").slice(0, 9);
        // Keep the '+' while the user is still typing the second block.
        input.value = hasPlus ? (secondClean ? `${first}+${secondClean}` : `${first}+`) : first;
      };
      input.onblur = () => {
        const parts = input.value.split("+", 2);
        const pad = (s: string) => (s ? s.replace(/\D/g, "").padStart(9, "0").slice(-9) : "".padStart(9, "0"));
        const first = pad(parts[0] ?? "");
        const secondRaw = parts[1] ?? "";
        if (secondRaw) {
          const second = pad(secondRaw);
          input.value = `${first}+${second}`;
        } else {
          input.value = first;
        }
      };
    } else if (key.endsWith("Number")) {
      input.type = "text";
      input.maxLength = 9;
      input.pattern = "\\d{9}";
      input.inputMode = "numeric";
      input.value = fieldValue.value;
      input.oninput = () => {
        input.value = input.value.replace(/\D/g, "").slice(0, 9);
      };
      input.onblur = () => {
        input.value = input.value.padStart(9, "0");
      };
    } else if (key.endsWith("taxYear")) {
      input.type = "text";
      input.maxLength = 4;
      input.pattern = "\\d{4}";
      input.inputMode = "numeric";
      input.value = fieldValue.value;
      input.oninput = () => {
        input.value = input.value.replace(/\D/g, "").slice(0, 4);
      };
    } else if (key.endsWith("Code")) {
      input.type = "text";
      input.maxLength = 3;
      input.pattern = "\\d{3}";
      input.inputMode = "numeric";
      input.value = fieldValue.value;
      input.oninput = () => {
        input.value = input.value.replace(/\D/g, "").slice(0, 3);
      };
    } else if (key.endsWith("Date")) {
      input.className = "field-date-input";
      input.type = "date";
      if (fieldValue.value === "" || fieldValue.value === null) {
        input.value = "";
      } else {
        input.value = fieldValue.value.split("/").reverse().join("-");
      }
      input.onblur = () => {
        if (input.value != "") {
          const isValidDateFormat: boolean = isDateFormatValid(input.value);
          if (!isValidDateFormat) {
            alert("פורמט תאריך לא חוקי. חייב להיות בפורמט dd/mm/yyyy " + input.value);
            input.value = "";
          } else {
            const isValidDate: boolean = isDateValid(input.value);
            if (!isValidDate) {
              alert("טווח תאריכים לא חוקי. מעל 100 שנים או בעתיד. " + input.value);
              input.value = "";
            }
          }
        }
      };
    } else if (key.endsWith("Months")) {
      input.type = "text";
      input.maxLength = 2;
      input.pattern = "\\d{1,2}";
      input.inputMode = "numeric";
      input.value = fieldValue.value;
      input.oninput = () => {
        input.value = input.value.replace(/\D/g, "").slice(0, 2);
      };
    } else if (key.endsWith("Integer") || fieldValue.type === "Integer" || isExceptionalIntegerField(key)) {
      input.type = "text";
      input.maxLength = MAX_INTEGER_LENGTH;
      input.pattern = "\\d+";
      input.inputMode = "numeric";
      input.value = Math.round(parseFloat(fieldValue.value)).toString();
      input.oninput = () => {
        const digits = input.value.replace(/\D/g, "").slice(0, MAX_INTEGER_LENGTH);
        input.value = digits || "0"; // Mustat have at least "0"
      };
    } else if (key.endsWith("Boolean")) {
      input.type = "checkbox";
      input.className = "custom-checkbox";
      input.value = fieldValue.value;
      input.checked = fieldValue.value === true || fieldValue.value === "true";
      input.onchange = () => {
        if (input.checked) {
          input.value = "true";
        } else {
          input.value = "false";
        }
      };
    } else if (key.endsWith("Options") || key.endsWith("Select")) {
      // Deal with this later
    } else if (key.endsWith("field867Type") || key.endsWith("field106Type")) {
      // Deal with this later
    } else if (key.endsWith("documentType")) {
      input.type = "text";
      input.value = fieldValue.value;
      if (fieldValue.value.length > 15) {
        input.title = fieldValue.value;
      } // Deal with this later
    } else {
      // 🟢 **Default: Currency Field (if no other condition matched)**
      input.type = "text";
      input.inputMode = "decimal";
      input.pattern = "-?\\d*(\\.\\d{0,2})?";
      input.dir = "ltr";
      input.style.textAlign = "right";

      let numericValue = parseFloat(fieldValue.value);
      if (isNaN(numericValue)) {
        numericValue = 0.0;
      }
      input.value = formatCurrencyWithSymbol(numericValue, fieldValue.currency);

      let savedCurrencySymbol: string = "";
      input.addEventListener("focus", (e) => {
        // Save the currencySymbol and remove it from the control while we edit.
        let rawValue = getNumericValue(input.value);
        savedCurrencySymbol = getCurrencySymbol(input.value);
        input.value = rawValue;

        currencyEventListener(input);
        // Cursor before decimal point.
        const cursorPosition = Math.max(input.value.length - 3, input.value.startsWith("-") ? 1 : 0);
        input.setSelectionRange(cursorPosition, cursorPosition);
      });
      // **Restrict typing to valid numeric input**
      input.addEventListener("input", (e) => {
        currencyEventListener(input);
      });

      // 🟢 **Format on Blur**
      input.addEventListener("blur", () => {
        let parsedNum = parseFloat(getNumericValue(input.value));
        if (isNaN(parsedNum)) {
          parsedNum = 0.0;
        }
        // Restore saved currency sumbol back to the control.
        input.value = formatCurrencyWithSymbol(parsedNum, savedCurrencySymbol);
      });
    }
  }

  function renderFields(fileData: any, accordianBody: HTMLDivElement, withAllFields = false) {
    // Store the action buttons before clearing
    const fieldsToggleLink = accordianBody.querySelector(".fields-toggle-link") as HTMLAnchorElement;
    const actionButtons = accordianBody.querySelectorAll(".form-action-button");
    const buttonsArray: HTMLButtonElement[] = Array.from(actionButtons) as HTMLButtonElement[];

    // Clear the body
    accordianBody.innerHTML = "";

    if (fieldsToggleLink) {
      accordianBody.appendChild(fieldsToggleLink);
    }

    function makeFieldName(itemTitle: string, index: number, key: string) {
      if (itemTitle != "") {
        return itemTitle + "[" + index + "]/" + key;
      } else {
        return key;
      }
    }

    function createFieldRow(container: HTMLElement, itemTitle: string, index: number, key: string, fieldValue: Value) {
      // Skip fields already displayed in the header
      if (excludedHeaderFields.includes(key)) return;
      const fieldRow = document.createElement("div") as HTMLDivElement;
      fieldRow.className = "field-row";

      let fieldLabel = document.createElement("label") as HTMLLabelElement;
      fieldLabel.textContent = getFriendlyName(key) + (key === "noteText" && hasAiIdentificationNote(fileData.noteText) ? " *" : "");
      const title = getElementTitle(key);
      if (title) {
        fieldLabel.title = title;
      }
      fieldLabel.className = "field-labelx";
      fieldRow.appendChild(fieldLabel);

      const fieldId = makeUniqueId();
      fieldLabel.setAttribute("for", fieldId);

      // For readOnlyFields, just create a label with the value
      if (readOnlyFields.includes(key)) {
        const valueLabel = document.createElement("span") as HTMLSpanElement;
        valueLabel.textContent = fieldValue.value || "";
        if (key === "fileName") {
          valueLabel.dir = "ltr";
          const storageProviderLink = createStorageProviderLink(fileData);
          if (storageProviderLink) {
            storageProviderLink.textContent = valueLabel.textContent;
            storageProviderLink.className = "";
            valueLabel.replaceChildren(storageProviderLink);
          }
        }
        valueLabel.className = "read-only-field-value";
        valueLabel.setAttribute("data-field-name", makeFieldName(itemTitle, index, key));
        valueLabel.id = fieldId;
        fieldRow.appendChild(valueLabel);
        container.appendChild(fieldRow);
        return;
      }

      if (key.endsWith("Select")) {
        // Create a dropdown with the options
        const dropdown = document.createElement("select") as HTMLSelectElement;
        dropdown.className = "editor-select";
        dropdown.id = fieldId;
        dropdown.name = key;
        dropdown.textContent = key;
        dropdown.setAttribute("data-field-name", makeFieldName(itemTitle, index, key));
        dropdown.appendChild(document.createTextNode(fieldValue.value));

        const options = getFriendlyOptions(key);
        options.forEach((option: string) => {
          const optionElement = document.createElement("option") as HTMLOptionElement;
          optionElement.value = option;
          optionElement.appendChild(document.createTextNode(option));
          dropdown.appendChild(optionElement);
        });
        // Select the option that is currently selected
        dropdown.value = fieldValue.value;
        addChangeHandler(dropdown, accordianBody);
        fieldRow.appendChild(dropdown);
      } else if (key.endsWith("Options")) {
        const radioGroup = document.createElement("div") as HTMLDivElement;
        radioGroup.setAttribute("data-field-name", makeFieldName(itemTitle, index, key));
        radioGroup.id = fieldId;
        radioGroup.className = "radio-group";

        const options = getFriendlyOptions(key);
        options.forEach((option: string) => {
          const radioButton = document.createElement("input") as HTMLInputElement;
          const label = document.createElement("label") as HTMLLabelElement;
          radioButton.type = "radio";
          radioButton.value = option;
          radioButton.className = "custom-radio";
          const name = getFriendlyOptionName(key);
          // Must have a unique name so that it doesnt get mixed up with other forms.
          radioButton.name = `${fileData.fileId}_${name}`;
          //radioButton.id = name + option;
          radioButton.checked = fieldValue.value === option;
          label.appendChild(radioButton);
          label.appendChild(document.createTextNode(option));
          radioGroup.appendChild(label);
        });
        addChangeHandler(radioGroup, accordianBody);
        fieldRow.appendChild(radioGroup);
      } else if (key.endsWith("field867Type") || key.endsWith("field106Type")) {
        // Create a dropdown with the options
        const dropdown = document.createElement("select") as HTMLSelectElement;
        dropdown.className = "editor-select";
        dropdown.id = fieldId;
        dropdown.name = key;
        dropdown.textContent = key;
        dropdown.setAttribute("data-field-name", makeFieldName(itemTitle, index, key));
        dropdown.appendChild(document.createTextNode(fieldValue.value));
        // Add options to the dropdown from the configuration data with NONE as the first option
        const formDetails = configurationData.formTypes.find((form) => form.formType === fileData.type) as { fieldTypes?: string[] };
        // Create a copy of fieldTypes array and add NONE to the beginning
        const fieldTypesWithNone = formDetails.fieldTypes ? ["NONE", ...formDetails.fieldTypes] : ["NONE"];

        fieldTypesWithNone.forEach((option: string) => {
          option = clearGenericOnlyIndicator(option);
          option = clearReadOnlyIndicator(option);
          const optionElement = document.createElement("option") as HTMLOptionElement;
          optionElement.value = option;
          const optionText = getOptionTextWithTaxCode(option);
          optionElement.appendChild(document.createTextNode(optionText));
          dropdown.appendChild(optionElement);
        });
        // Select the option that is currently selected
        dropdown.value = fieldValue.value;
        addChangeHandler(dropdown, accordianBody);
        fieldRow.appendChild(dropdown);
      } else if (key.endsWith("Text")) {
        const textarea = document.createElement("textarea");
        textarea.className = "field-text-input";
        textarea.setAttribute("data-field-name", makeFieldName(itemTitle, index, key));
        textarea.id = fieldId;
        formatTextArea(key, textarea, fieldValue);
        addChangeHandler(textarea, accordianBody);
        fieldRow.appendChild(textarea);
      } else {
        let input = document.createElement("input") as HTMLInputElement;
        input.className = fieldValue.readonly ? "field-input-readonly" : "field-input";
        input.setAttribute("data-field-name", makeFieldName(itemTitle, index, key));
        // Associate the input with a unique ID and connect it to the label so that screen readers can read the label when the input is focused.
        input.id = fieldId;

        // 🟢 **Apply Field Formatting Rules**
        formatInput(key, input, fieldValue);
        addChangeHandler(input, accordianBody);
        fieldRow.appendChild(input);
      }

      if (key.includes("_")) {
        // Field code from friendlyNames[key]. It is the text after the underscore.
        const fieldCode = getTaxCodeFromFieldName(key);
        const codeLabel = document.createElement("label");
        codeLabel.textContent = fieldCode;
        codeLabel.className = "codeLabel";
        codeLabel.setAttribute("for", fieldId);
        fieldRow.appendChild(codeLabel);
      }
      container.appendChild(fieldRow);
    }

    function populateField(container: HTMLElement, key: string, fieldValue: Value) {
      // Find the field in the container
      const field = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(`input[data-field-name="${key}"], textarea[data-field-name="${key}"]`);
      if (field) {
        if (field instanceof HTMLTextAreaElement) {
          formatTextArea(key, field, fieldValue);
        } else {
          formatInput(key, field, fieldValue);
        }
        addChangeHandler(field, accordianBody);
      }
    }
    function renderItemArray(itemArray: any, accordianBody: HTMLDivElement, title: string, addButtonLabel: string, itemTemplate: any, withAllFields: boolean) {
      if (itemArray) {
        // Title for the children or generic fields with a control button before the title, that adds a new item.
        const titleElement = document.createElement("div") as HTMLDivElement;
        const titleText = getFriendlyName(title);
        titleElement.textContent = titleText;
        titleElement.className = "item-title";
        titleElement.setAttribute("name", title);
        accordianBody.appendChild(titleElement);
        // Add a button to add a new item on the same line as the title
        const addItemButton = document.createElement("button");
        addItemButton.type = "button";
        addItemButton.textContent = addButtonLabel;
        addItemButton.className = "form-add-item-button";
        titleElement.appendChild(addItemButton);
        addItemButton.onclick = () => {
          // Update the form from the controls
          const updatedAllFilesData = updateFormAllFields(allFilesData, fileData.fileId, fileData.type, getDataFromControls(accordianBody, fileData), withAllFields);
          if (updatedAllFilesData) {
            // Find the form in the allFilesData array.
            const formIndex = updatedAllFilesData.findIndex((form: any) => form.fileId === fileData.fileId);
            if (formIndex !== -1) {
              // Add the new item to the item array
              updatedAllFilesData[formIndex][title].push(itemTemplate);
              fileData = updatedAllFilesData[formIndex];

              // Re-render the fields
              renderFields(fileData, accordianBody, withAllFields);
            }
            enableFormActionButtons(accordianBody);
          }
        };

        // Process child or generic fields inside `data` (thinner border)
        let itemCount = 0;
        itemArray.forEach((item: any, index: number) => {
          itemCount++;
          // Title and container for the item
          const itemContainer = document.createElement("div") as HTMLDivElement;
          itemContainer.className = "item-container";
          itemContainer.setAttribute("name", title);

          const itemTitleText = document.createElement("label") as HTMLLabelElement;
          itemTitleText.textContent = titleText + " " + itemCount;
          itemTitleText.className = "item-title-text";
          itemContainer.appendChild(itemTitleText);

          // Add remove button
          const deleteItemButton = document.createElement("button") as HTMLButtonElement;
          deleteItemButton.type = "button";
          deleteItemButton.textContent = "🗑️";
          deleteItemButton.className = "delete-item-button";
          deleteItemButton.onclick = () => {
            // Update the form from the controls
            const updatedAllFilesData = updateFormAllFields(allFilesData, fileData.fileId, fileData.type, getDataFromControls(accordianBody, fileData), withAllFields);
            if (updatedAllFilesData) {
              // Find the form in the allFilesData array.
              const formIndex = updatedAllFilesData.findIndex((form: any) => form.fileId === fileData.fileId);
              if (formIndex !== -1) {
                // Remove the item from the item array
                updatedAllFilesData[formIndex][title].splice(index, 1);

                // Re-render the fields
                renderFields(updatedAllFilesData[formIndex], accordianBody, withAllFields);
              }
              enableFormActionButtons(accordianBody);
            }
          };
          itemContainer.appendChild(deleteItemButton);

          accordianBody.appendChild(itemContainer);

          let currentCurrency: string = "ILS";
          Object.entries(item).forEach(([key, value]) => {
            let fieldValue: Value = {
              type: "any",
              value: value,
              currency: key.includes("FXX") ? currentCurrency : "ILS",
              readonly: false,
            };
            if (key === "currencySelect") {
              // This sets the currency for all subsequent fields with FXX in the name of this item until another currencySelect field is encountered.
              currentCurrency = value as string;
            }
            if (key === "value" && ((item.field867Type && isExceptionalIntegerField(item.field867Type)) || (item.field106Type && isExceptionalIntegerField(item.field106Type)))) {
              fieldValue.type = "Integer";
            }
            createFieldRow(itemContainer, title, index, key, fieldValue);
          });
        });
      }
    }

    // A field is read-only if the form's configured fieldTypes contain a read-only or generic-only field.
    function isReadOnlyField(key: string): boolean {
      const form = configurationData.formTypes.find((f) => f.formType === fileData.type) as { fieldTypes?: string[] } | undefined;
      return !!(form?.fieldTypes?.includes(READ_ONLY_FIELD_PREFIX + key) || form?.fieldTypes?.includes(GENERIC_ONLY_FIELD_PREFIX + key));
    }

    let currentCurrency: string = "ILS";
    // Process main fields (thicker border)
    Object.entries(fileData).forEach(([key, value]) => {
      if (!collectionNamesSet.has(key)) {
        const fieldValue: Value = {
          type: "any",
          value: value,
          currency: key.includes("FXX") ? currentCurrency : "ILS",
          readonly: false,
        };
        if (key === "currencySelect") {
          // This sets the currency for all subsequent fields that have FXX in their name.
          currentCurrency = value as string;
        }
        createFieldRow(accordianBody, "", 0, key, fieldValue);
      } else if (key === "children") {
        renderItemArray(fileData.children, accordianBody, "children", "הוספת ילד", Child, withAllFields);
      }
    });
    // If it is an 867 form and we are not on mobile we render according to the template
    if (fileData.documentType === "טופס 867" && window.innerWidth > 768 && withAllFields) {
      // Clone template_867_2022
      const template = document.getElementById(template867YearsMap[fileData.taxYear as keyof typeof template867YearsMap]) as HTMLDivElement;
      const clone = template.cloneNode(true) as HTMLDivElement;
      clone.id = "";
      // Populate the clone with the fileData
      Object.entries(fileData.fields || {}).forEach(([key, value]) => {
        const fieldValue: Value = {
          type: "any",
          value: value,
          currency: "",
          readonly: isReadOnlyField(key),
        };
        populateField(clone, key, fieldValue);
      });
      clone.removeAttribute("hidden");
      accordianBody.appendChild(clone);
    } else {
      // Process nested fields inside `fileData.fields` (thinner border)
      Object.entries(fileData.fields || {}).forEach(([key, value]) => {
        const v = value || "";
        if ((!isFieldValidForTaxYear(key, fileData.taxYear) && v === "0.00") || hasGenericOnlyIndicator(key) || (hasReadOnlyIndicator(key) && v === "0.00")) {
          //   debug("field " + key + " value " + v + " type " + (value as any).type + " is not shown " + fileData.taxYear);
          return;
        }
        const fieldValue: Value = {
          type: "any",
          value: value,
          currency: "",
          readonly: isReadOnlyField(key),
        };
        createFieldRow(accordianBody, "", 0, key, fieldValue);
      });
    }

    const formDetails = configurationData.formTypes.find((form) => form.formType === fileData.type) as { fieldTypes?: string[] };
	if (!formDetails) {
		debug("Form details not found for form " + fileData);
		addMessage("Form type is not supported by the server - " + fileData.type);
		return;
	}

    if (formDetails.fieldTypes ? formDetails.fieldTypes.length > 0 : false) {
      const itemTemplate = is106TypeForm(fileData) ? Generic106Item : Generic867Item;
      // Call the function for generic fields only if there is at least one type.
      renderItemArray(fileData.genericFields, accordianBody, "genericFields", "הוספת שדה", itemTemplate, withAllFields);
    }

    renderItemArray(fileData.distributions, accordianBody, "distributions", "הוספת שדה", DistributionItem, withAllFields);

    // Create a container for action buttons and help link
    const actionButtonsContainer = document.createElement("div") as HTMLDivElement;
    actionButtonsContainer.className = "form-actions-container";

    // Re-add the action buttons (or create new ones if this is the first render)
    if (buttonsArray.length > 0) {
      buttonsArray.forEach((button) => {
        actionButtonsContainer.appendChild(button);
      });
    } else {
      // This is the first render, create new buttons.
      displayFileInfoButtons(actionButtonsContainer, fileData, accordianBody, allFilesData, withAllFields);
    }

    // Add help link to the same container
    addHelpLink(actionButtonsContainer, fileData.documentType);

    accordianBody.appendChild(actionButtonsContainer);
  }

  function getTaxCodeFromFieldName(fieldName: string): string {
    if (fieldName.includes("_")) {
      const parts = fieldName.split("_");
      if (parts.length > 2) {
        return " (" + parts[1] + "/" + parts[2] + ")";
      } else if (parts.length > 1) {
        return " (" + parts[1] + ")";
      }
    }
    return "";
  }

  function getOptionTextWithTaxCode(option: string) {
    let optionText = getFriendlyName(option);
    if (option.includes("_")) {
      // Field code from friendlyNames[key]. It is the text after the underscore. can be 1 or two codes.
      const parts = option.split("_");
      if (parts.length > 2) {
        optionText += " (" + parts[1] + "/" + parts[2] + ")";
      } else if (parts.length > 1) {
        optionText += " (" + parts[1] + ")";
      }
    }
    return optionText;
  }

  /**
   * Get the appropriate help section ID based on document type
   * @param documentType - The type of document
   * @returns The help section ID to link to
   */
  function getHelpSectionId(documentType: string): string {
    // Find the doc-item element that matches the document type
    const docItem = document.querySelector(`[data-doc-typename="${documentType}"]`) as HTMLElement;

    if (docItem) {
      // Get the data-doc-type attribute which contains the help section ID
      return docItem.getAttribute("data-doc-type") || "unsupported";
    }

    // Fallback for error cases
    if (documentType === "FormError" || documentType === "Error") {
      return "unsupported";
    }

    // Default fallback
    return "unsupported";
  }

  /**
   * Create and add a help link to the container
   * @param container - The container element (accordion body or action buttons container)
   * @param documentType - The type of document
   */
  function addHelpLink(container: HTMLDivElement, documentType: string) {
    const helpLink = document.createElement("a") as HTMLAnchorElement;
    helpLink.href = `help.html#${getHelpSectionId(documentType)}`;
    helpLink.textContent = "עזרה למסמך זה";
    helpLink.className = "help-link";
    helpLink.title = "פתח עזרה למסמך זה";

    container.appendChild(helpLink);
  }

  // Called when a form field is changed
  function addChangeHandler(field: HTMLElement, accordianBody: HTMLDivElement) {
    const savedValue = (field as HTMLInputElement).value;
    field.addEventListener("change", () => {
      // make the background green by adjusting the css class
      setFieldChanged(field);
      // enable save and cancel buttons
      enableFormActionButtons(accordianBody);

      // Handle the special case of switching between a number and integer option in the select control of an item.
      formatValueFieldBySelectOption(field);
    });
    field.addEventListener("input", () => {
      // enable save and cancel buttons
      enableFormActionButtons(accordianBody);
    });
    // Lose focus. remove changed if the value is the same as the saved value
    field.addEventListener("blur", () => {
      if ((field as HTMLInputElement).value === savedValue) {
        setFieldNotChanged(field);
      }
    });
    // Check if it is a select and within an item
  }

  // Handle the special case of switching between a number and integer option in the select control of an item.
  function formatValueFieldBySelectOption(field: HTMLElement) {
    // check if field has an ancestor with the class "item-container" and if it is a select
    const itemContainer = field.closest(".item-container");
    if (itemContainer && field.tagName === "SELECT") {
      // Get the selected option
      const selectedOption = (field as HTMLSelectElement).value;
      // If it is an exceptional field type, we need to update the field with the option text
      const valueField = itemContainer.querySelector("input[data-field-name='value']") as HTMLInputElement;
      if (valueField) {
        if (isExceptionalIntegerField(selectedOption)) {
          // Format it as an integer
          formatInput(valueField.getAttribute("data-field-name") as string, valueField, { type: "Integer", value: "0", currency: "", readonly: false });
        } else {
          formatInput(valueField.getAttribute("data-field-name") as string, valueField, { type: "any", value: "0", currency: "", readonly: false });
        }
      }
    }
  }

  // Called to clear the effect of the change handler
  //   function clearChanged(accordianBody: HTMLDivElement) {
  //     // Collect all inputs and controls
  //     const allElements = [
  //       ...Array.from(accordianBody.querySelectorAll("input[data-field-name], select[data-field-name], div[data-field-name]")),
  //       ...Array.from(accordianBody.querySelectorAll(".item-container input[data-field-name], .item-container select[data-field-name], .item-container div[data-field-name]")),
  //       ...(accordianBody.closest(".accordion-container")?.querySelector(".header-fields-wrapper")?.querySelectorAll("input[data-field-name], select[data-field-name], div[data-field-name]") || []),
  //     ];
  //     // Clear changed class from all inputs and controls
  //     allElements.forEach((element) => {
  //       element.classList.remove("changed");
  //       element.classList.remove("error");
  //     });
  //     // Disable save and cancel buttons
  //     accordianBody.querySelectorAll(".form-action-button").forEach((button) => {
  //       (button as HTMLButtonElement).disabled = true;
  //     });
  //   }
  /* **************** display header for file info ******************** */

  function displayFileInfoHeader(expandableArea: HTMLDivElement, data: any) {
    // Caption row for the accordion headers
    const captionsRow = document.createElement("div") as HTMLDivElement;
    captionsRow.className = "caption-row";
    captionsRow.id = "captionsRow";

    const headerCaptions = [
      { text: "", width: "40px" },
      //{ text: "שנה", width: "100px" },
      { text: "סוג מסמך", width: "190px" },
      { text: "שם האירגון", width: "200px" },
      { text: "שם", width: "200px" },
      { text: "מספר זיהוי", width: "150px" },
      //{ text: "שם הקובץ", width: "200px" },
    ];

    headerCaptions.forEach((caption) => {
      const captionElement = document.createElement("div") as HTMLDivElement;
      captionElement.textContent = caption.text;
      captionElement.className = "caption-element";
      captionElement.style.flex = `0 0 ${caption.width}`;
      captionsRow.appendChild(captionElement);
    });

    expandableArea.appendChild(captionsRow);
    // Hide the header if it's a mobile screen or if there are no files
    function setHeaderVisibility() {
      if (window.innerWidth <= 768 || data.length === 0) {
        captionsRow.style.display = "none";
      } else {
        captionsRow.style.display = "flex";
      }
    }
    // Run on page load
    setHeaderVisibility();

    // Update when resizing
    window.addEventListener("resize", setHeaderVisibility);
  }

  /* ********************************** create +_ button ************************************** */
  function displayFileInfoPlusMinusButton(accordionBody: HTMLElement, accordionToggleButton: HTMLButtonElement) {
    accordionToggleButton.textContent = "▼";
    accordionToggleButton.className = "accordion-toggle-button";

    accordionToggleButton.onclick = () => {
      accordionBody.style.display = accordionBody.style.display === "none" ? "block" : "none";
      accordionToggleButton.textContent = accordionToggleButton.textContent === "▼" ? "▲" : "▼";
    };
  }

  function displayFileInfoLine(accordianBody: HTMLDivElement, headerFieldsContainer: HTMLDivElement, fileData: any) {
    // Create a wrapper for the header fields
    const fieldsWrapper = document.createElement("div");
    fieldsWrapper.className = "header-fields-wrapper"; // Used for layout styling

    function createHeaderInput(value: any, fieldName: string, isEditable = true) {
      const fieldContainer = document.createElement("div") as HTMLDivElement;
      fieldContainer.className = "field-container"; // Used for mobile layout

      // Create label (only visible on mobile)
      const headerFieldlabel = document.createElement("label");
      headerFieldlabel.textContent = getFriendlyName(fieldName);
      headerFieldlabel.className = "headerfield-label";

      // Create input field
      const input = document.createElement("input") as HTMLInputElement;
      input.setAttribute("data-field-name", fieldName);
      input.className = "header-input";
      if (!isEditable) {
        input.readOnly = true;
        input.tabIndex = -1;
        input.onfocus = () => {
          input.blur();
        };
        input.classList.add("read-only");
      }
      const fieldId = makeUniqueId();
      input.id = fieldId;
      headerFieldlabel.setAttribute("for", fieldId);

      const fieldValue: Value = {
        type: "any",
        value: value,
        currency: "",
        readonly: false,
      };
      formatInput(fieldName, input, fieldValue);
      addChangeHandler(input, accordianBody);
      // Append label and input (label appears only in mobile)
      fieldContainer.appendChild(headerFieldlabel);
      fieldContainer.appendChild(input);

      return fieldContainer;
    }

    // Append fields to the wrapper
    const documentTypeField = createHeaderInput(fileData.documentType, "documentType", false);
    const documentTypeInput = documentTypeField.querySelector("input");
    if (documentTypeInput && hasAiIdentificationNote(fileData.noteText)) {
      documentTypeInput.dataset.originalValue = documentTypeInput.value;
      documentTypeInput.value += " *";
      documentTypeInput.title = documentNoteTitle;
    }
    fieldsWrapper.appendChild(documentTypeField); // Read only
    fieldsWrapper.appendChild(createHeaderInput(fileData.organizationName, "organizationName", true));
    fieldsWrapper.appendChild(createHeaderInput(fileData.clientName, "clientName", true));
    fieldsWrapper.appendChild(createHeaderInput(fileData.clientIdentificationNumber, "clientIdentificationNumber", true));

    // Append the wrapper to the container
    headerFieldsContainer.appendChild(fieldsWrapper);
  }

  /* ********************************** create delete button ************************************** */
  function displayFileInfoDeleteButton(editorDeleteButton: HTMLButtonElement, fileData: any, accordionContainer: HTMLDivElement) {
    editorDeleteButton.type = "button";
    editorDeleteButton.textContent = "🗑️";
    editorDeleteButton.className = "delete-button";

    editorDeleteButton.onclick = async () => {
      // Helper performing the common UI updates after a successful delete
      function handleDeleteSuccess() {
        clearMessages();
        addMessage("מסמך נמחק בהצלחה!", "success");

        const yearContainer = accordionContainer.closest(".date-accordion-container");
        if (yearContainer) {
          const yearBody = yearContainer.querySelector(".date-accordion-body");
          /* 1 for the last file and 1 the captions row. */
          if (yearBody && yearBody.children.length === 2) {
            yearContainer.remove();
          } else {
            accordionContainer.remove();
          }
        }

        const backupFormIndex = backupAllFilesData.findIndex((form: any) => form.fileId === fileData.fileId);
        if (backupFormIndex !== -1) {
          backupAllFilesData.splice(backupFormIndex, 1);
        }
        const formIndex = allFilesData.findIndex((form: any) => form.fileId === fileData.fileId);
        if (formIndex !== -1) {
          allFilesData.splice(formIndex, 1);
        }
        globalWithAllFieldsMap.delete(fileData.fileId);

        const hasEntries = editableFileListHasEntries();

        updateButtons(hasEntries);
        fileModifiedActions(hasEntries);
      }

      try {
        showProgressOverlay("מוחק קובץ...", { showCancelButton: false });
        if (isAnonymous()) {
          const deleted = await deleteFileFromLocalStorage(fileData.fileId);
          if (!deleted) {
            // If deletion failed, abort further UI changes
            return;
          }
        } else {
          const deleteUrl = `${API_BASE_URL}/deleteForm?fileId=${fileData.fileId}&customerDataEntryName=${encodeURIComponent(selectedCustomerDataEntryName)}`;
          const response = await fetch(deleteUrl, {
            method: "DELETE",
            credentials: "include",
            ...fetchConfig,
          });
          if (!(await handleResponse(response, "Delete failed"))) {
            return;
          }
        }
        handleDeleteSuccess();
      } catch (error) {
        addMessage("שגיאה במחיקת קובץ. אנא נסה שוב.", "error");
        console.error("Delete error:", error);
      } finally {
        hideProgressOverlay();
      }
    };
  }

  async function displayFileInfoButtons(actionButtonsContainer: HTMLDivElement, fileData: any, accordianBody: HTMLDivElement, allFilesData: any, withAllFields: boolean) {
    // Create the save button
    const saveButton = document.createElement("button") as HTMLButtonElement;
    saveButton.type = "button";
    saveButton.className = "form-action-button form-save-button";
    setFormActionButtonState(saveButton, false);
    saveButton.textContent = "שמור שינויים";
    saveButton.title = "שומר את השינויים בטופס. Ctrl+לחיצה מייצאת את הטופס לקובץ JSON";

    // Create the cancel button
    const cancelButton = document.createElement("button") as HTMLButtonElement;
    cancelButton.type = "button";
    cancelButton.className = "form-action-button";
    cancelButton.disabled = true;
    cancelButton.textContent = "ביטול שינויים";

    // Add buttons to the container
    actionButtonsContainer.appendChild(saveButton);
    actionButtonsContainer.appendChild(cancelButton);

    // Cancel button behavior: Restore original file info
    cancelButton.onclick = async () => {
      // Restore only this form from the backupAllFilesData
      const backupFormIndex = backupAllFilesData.findIndex((form: any) => form.fileId === fileData.fileId);
      if (backupFormIndex !== -1) {
        // Replace the form in the allFilesData array with the form in the backupAllFilesData array
        renderFields(backupAllFilesData[backupFormIndex], accordianBody, withAllFields);
        clearAllChanged(accordianBody);
      }
    };

    // Save button behavior: Process and save the data
    saveButton.onclick = async (event: MouseEvent) => {
      // Check if Ctrl key is pressed
      if (event.ctrlKey) {
        saveButton.classList.add("save-button-exporting");
        try {
          const formData = getDataFromControls(accordianBody, fileData);
          await exportSingleForm(formData);
        } catch (error) {
          console.error("Export form failed:", error);
          addMessage("שגיאה בייצוא המסמך: " + (error instanceof Error ? error.message : String(error)), "error");
        } finally {
          saveButton.classList.remove("save-button-exporting");
        }
        return;
      }

      if (saveButton.getAttribute("aria-disabled") === "true") return;

      try {
        // Normal save behavior (existing code)
        const formData = getDataFromControls(accordianBody, fileData);
        showProgressOverlay("שמירת נתונים", { showCancelButton: false });
        const updatedData = await updateForm(fileData.fileId, formData);
        if (updatedData) {
          // Just update the backupAllFilesData with the updatedData
          const formIndex = updatedData.findIndex((form: any) => form.fileId === fileData.fileId);
          if (formIndex !== -1) {
            const backupFormIndex = backupAllFilesData.findIndex((form: any) => form.fileId === fileData.fileId);
            if (backupFormIndex !== -1) {
              // Create a new object from the updatedData that takes account of withAllFields.
              const updatedBackupData = updateFormAllFields(backupAllFilesData, fileData.fileId, fileData.type, updatedData[formIndex], withAllFields);
              if (updatedBackupData) {
                // Replace the form in the allFilesData array with the form in the backupAllFilesData array
                backupAllFilesData[backupFormIndex] = updatedBackupData[backupFormIndex];
                const currentFormIndex = allFilesData.findIndex((form: any) => form.fileId === fileData.fileId);
                if (currentFormIndex !== -1) allFilesData[currentFormIndex] = updatedBackupData[backupFormIndex];
              }
              const accordionContainer = accordianBody.closest(".accordion-container");
              if (accordionContainer) {
                redrawDocumentTypeNoteIndicator(accordionContainer, backupAllFilesData[backupFormIndex]);
              }
              // Update the display
              renderFields(backupAllFilesData[backupFormIndex], accordianBody, withAllFields);
            }
          }
          clearAllChanged(accordianBody);
          fileModifiedActions(editableFileListHasEntries());
          clearMessages();
          addMessage("נתונים נשמרו בהצלחה", "success");
        }
      } finally {
        hideProgressOverlay();
      }
    };
  }

}

function getFormExportData(form: any) {
  const { fileId, ...exportData } = form;
  return exportData;
}

function getCustomerExportFileName(customerName: string): string {
  const safeCustomerName = customerName.replace(/[<>:"/\\|?*\u0000-\u001f\u007f-\u009f]/g, "_");
  return `Taxesil_${safeCustomerName}.json`;
}

async function getExportDbVer(): Promise<number | null> {
  let basicInfo = await getBasicInfo();
  if (!Number.isInteger(basicInfo?.dbVer)) {
    basicInfo = await getBasicInfo(true);
  }
  if (!Number.isInteger(basicInfo?.dbVer)) {
    addMessage("לא ניתן לקבל את גרסת מסד הנתונים לייצוא", "error");
    return null;
  }
  return basicInfo.dbVer;
}

export async function exportSingleForm(form: any) {
  const dbVer = await getExportDbVer();
  if (dbVer === null) return;
  const fileName = form.fileName ? form.fileName.replace(/\.[^/.]+$/, "") + ".json" : "form.json";
  await exportFormsAsJson({ exportedDocument: { dbVer, Document: getFormExportData(form) } }, fileName);
}

async function exportFormsAsJson(data: unknown, fileName: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  if (navigator.share && /Android|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)) {
    try {
      const file = new File([blob], fileName, { type: "application/json" });
      await navigator.share({
        title: "Form Data Export",
        text: "Exported form data as JSON",
        files: [file],
      });
      addMessage("קובץ JSON נשלח בהצלחה", "success");
      return;
    } catch (error) {
      // Fall back to downloading if sharing is unavailable or fails.
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  addMessage("קובץ JSON נשמר בהצלחה", "success");
}

// Global variables to store data for saveAllChanges function
let globalAllFilesData: any = null;
let globalBackupAllFilesData: any = null;
let globalRenderFields: ((fileData: any, accordianBody: HTMLDivElement, withAllFields?: boolean) => void) | null = null;
let globalWithAllFieldsMap: Map<string, boolean> = new Map();

export async function exportAllForms() {
  if (!Array.isArray(globalAllFilesData) || globalAllFilesData.length === 0) {
    addMessage("אין טפסים לייצוא", "info");
    return;
  }
  const dbVer = await getExportDbVer();
  if (dbVer === null) return;
  const bodies = new Map<string, HTMLDivElement>();
  document.querySelectorAll("#expandableAreaUploadFiles #accordionContainer").forEach((container) => {
    const fileId = container.getAttribute("data-file-id");
    const body = container.querySelector(".accordian-body") as HTMLDivElement | null;
    if (fileId && body) bodies.set(fileId, body);
  });
  const forms = globalAllFilesData.map((file: any) => {
    const body = bodies.get(file.fileId);
    return getFormExportData(body ? getDataFromControls(body, file) : file);
  });
  const data = {
    exportedDocuments: {
      customerName: selectedCustomerDataEntryName,
      exportTime: new Date().toISOString(),
      dbVer,
      Documents: forms,
    },
  };
  await exportFormsAsJson(data, getCustomerExportFileName(selectedCustomerDataEntryName));
}

export async function saveAllChanges() {
  try {
    // Check if we have the required data
    if (!globalAllFilesData || !globalBackupAllFilesData) {
      addMessage("נתונים לא זמינים לשמירה", "error");
      return;
    }

    // Find all enabled save buttons
    const enabledSaveButtons = getEnabledSaveButtons();

    if (enabledSaveButtons.length === 0) {
      addMessage("אין שינויים לשמירה", "info");
      return;
    }

    let successCount = 0;
    let errorCount = 0;

    showProgressOverlay("שמירת נתונים", {
      showCancelButton: true,
      total: enabledSaveButtons.length,
      unit: "מסמכים",
    });
    updateProgress(1);
    // Process each enabled save button
    for (const saveButton of enabledSaveButtons) {
      try {
        // Find the accordion body containing this save button
        const accordianBody = saveButton.closest(".accordian-body") as HTMLDivElement;
        if (!accordianBody) {
          console.warn("Could not find accordion body for save button");
          errorCount++;
          continue;
        }

        // Find the accordion container to get fileData
        const accordionContainer = accordianBody.closest("#accordionContainer") as HTMLDivElement;
        if (!accordionContainer) {
          console.warn("Could not find accordion container for save button");
          errorCount++;
          continue;
        }

        // Get fileData from the accordion container's data attributes
        const fileId = accordionContainer.getAttribute("data-file-id");

        if (!fileId) {
          console.warn("Could not find fileId for accordion container");
          errorCount++;
          continue;
        }

        // Find the fileData object from allFilesData
        const fileData = globalAllFilesData.find((file: any) => file.fileId === fileId);
        if (!fileData) {
          console.warn(`Could not find fileData for fileId: ${fileId}`);
          errorCount++;
          continue;
        }

        // Get the withAllFields value for this file
        const withAllFields = globalWithAllFieldsMap.get(fileId) || false;

        // Get form data from controls (same as line 1511)
        const formData = getDataFromControls(accordianBody, fileData);

        // Update the form (same as line 1512)
        const updatedData = await updateForm(fileData.fileId, formData);

        if (updatedData && Array.isArray(updatedData)) {
          updateProgress(++successCount + 1);

          // Update the backup data (similar to lines 1522-1535)
          const formIndex = updatedData.findIndex((form: any) => form.fileId === fileData.fileId);
          if (formIndex !== -1) {
            const backupFormIndex = globalBackupAllFilesData.findIndex((form: any) => form.fileId === fileData.fileId);
            if (backupFormIndex !== -1) {
              const updatedBackupData = updateFormAllFields(globalBackupAllFilesData, fileData.fileId, fileData.type, updatedData[formIndex], withAllFields);
              if (updatedBackupData) {
                globalBackupAllFilesData[backupFormIndex] = updatedBackupData[backupFormIndex];
                const currentFormIndex = globalAllFilesData.findIndex((form: any) => form.fileId === fileData.fileId);
                if (currentFormIndex !== -1) globalAllFilesData[currentFormIndex] = updatedBackupData[backupFormIndex];
              }
              redrawDocumentTypeNoteIndicator(accordionContainer, globalBackupAllFilesData[backupFormIndex]);
              // Update the display
              globalRenderFields?.(globalBackupAllFilesData[backupFormIndex], accordianBody, withAllFields);
            }
          }

          // Clear changed state and update UI
          clearAllChanged(accordianBody);
        } else {
          errorCount++;
        }
      } catch (error) {
        console.error("Error saving form:", error);
        errorCount++;
      }
    }

    // Update UI and show results
    fileModifiedActions(editableFileListHasEntries());

    if (successCount > 0 && errorCount === 0) {
      clearMessages();
      addMessage(`כל השינויים נשמרו בהצלחה (${successCount} טפסים)`, "success");
    } else if (successCount > 0 && errorCount > 0) {
      addMessage(`נשמרו ${successCount} טפסים, ${errorCount} שגיאות`, "warning");
    } else {
      addMessage("שגיאה בשמירת השינויים", "error");
    }
  } catch (error) {
    console.error("Error in saveAllChanges:", error);
    addMessage("שגיאה כללית בשמירת השינויים", "error");
  } finally {
    hideProgressOverlay();
  }
}
