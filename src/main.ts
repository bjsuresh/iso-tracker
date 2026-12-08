import { bootstrapApplication } from '@angular/platform-browser';
import { addIcons } from 'ionicons';
import {
  addOutline, archiveOutline, calendarOutline, checkmarkCircle, checkmarkOutline, chevronBack, chevronForward, closeOutline,
  cloudDownloadOutline, cloudUploadOutline, copyOutline, createOutline, documentTextOutline, downloadOutline,
  folderOpenOutline, gridOutline, listOutline, printOutline, refreshOutline, saveOutline, searchOutline,
  settingsOutline, speedometerOutline, timeOutline, todayOutline, trashOutline, warningOutline,
  ellipsisVertical, alertCircleOutline, briefcaseOutline, flashOutline, syncOutline, pulseOutline,
  logInOutline, logOutOutline, personAddOutline,
} from 'ionicons/icons';
import { App } from './app/app';
import { appConfig } from './app/app.config';

addIcons({
  addOutline, archiveOutline, calendarOutline, checkmarkCircle, checkmarkOutline, chevronBack, chevronForward, closeOutline,
  cloudDownloadOutline, cloudUploadOutline, copyOutline, createOutline, documentTextOutline, downloadOutline,
  folderOpenOutline, gridOutline, listOutline, printOutline, refreshOutline, saveOutline, searchOutline,
  settingsOutline, speedometerOutline, timeOutline, todayOutline, trashOutline, warningOutline,
  ellipsisVertical, alertCircleOutline, briefcaseOutline, flashOutline, syncOutline, pulseOutline,
  logInOutline, logOutOutline, personAddOutline,
});

bootstrapApplication(App, appConfig).catch((err) => console.error(err));
