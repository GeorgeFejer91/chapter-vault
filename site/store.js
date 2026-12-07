const database = new Promise((resolve, reject) => {
  const namespace = new URL('.', location.href).pathname
  const request = indexedDB.open('chapter-vault:' + namespace, 1)
  request.onupgradeneeded = () => request.result.createObjectStore('vault')
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

async function transact(mode, run) {
  const db = await database
  return new Promise((resolve, reject) => {
    const tx = db.transaction('vault', mode)
    const request = run(tx.objectStore('vault'))
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = tx.onerror = () => reject(tx.error ?? request.error)
  })
}

export const get = key => transact('readonly', store => store.get(key))
export const put = (key, value) => transact('readwrite', store => store.put(value, key))
export const remove = key => transact('readwrite', store => store.delete(key))
