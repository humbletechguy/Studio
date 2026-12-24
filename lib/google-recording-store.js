import {authorizeSong} from './google-song-access.js';
import {driveForOwner} from './google-drive.js';
import {randomUUID} from 'node:crypto';
// Internal helpers: persist manifest securely before exposing any upload operation.
export async function prepareRecording(auth,{songId,contributorId,name,mimeType,size}){
 if(typeof name!=='string'||!name.trim()||name.length>180||!Number.isSafeInteger(size)||size<=0||size>2147483648||typeof mimeType!=='string'||!/^audio\/[a-zA-Z0-9.+-]+$/.test(mimeType))throw new Error('Invalid recording');
 const access=await authorizeSong(auth,songId,contributorId);
 const recordingId=randomUUID();
 const drive=await driveForOwner(access.storageOwnerId);
 const folders=await drive.songFolders(access.songId,access.title);
 const session=await drive.beginUpload({parent:folders.recordings,name,mimeType,size,recordingId});
 return {recordingId,...access,parent:folders.recordings,session,name,mimeType,size};
}
// Manifest must be loaded from trusted server storage, not request body.
export async function verifyRecording(auth,manifest,fileId){
 const access=await authorizeSong(auth,manifest.songId);
 if(access.uploaderId!==manifest.uploaderId||access.storageOwnerId!==manifest.storageOwnerId)throw new Error('Recording access denied');
 const drive=await driveForOwner(manifest.storageOwnerId);
 const file=await drive.metadata(fileId);
 if(file.id!==fileId||file.trashed!==false||file.appProperties?.studioRecordingId!==manifest.recordingId||!file.parents?.includes(manifest.parent)||String(file.size)!==String(manifest.size)||! /^[a-f0-9]{32}$/i.test(file.md5Checksum||''))throw new Error('Recording verification failed');
 return {fileId:file.id,size:Number(file.size),checksum:file.md5Checksum};
}
