// Hands the browser a file to save.

export function downloadFile(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Safari reads the file after the click returns; releasing it at once
  // can cancel the download.
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
