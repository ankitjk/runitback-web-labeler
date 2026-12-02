// Handing a file to the person. A page cannot write to disk: it gives the
// browser the text and a name, and the browser downloads it. The page is not
// told whether the download arrived.
export function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
