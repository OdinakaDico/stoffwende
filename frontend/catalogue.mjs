// Use from a frontend served on the API origin or behind a same-origin proxy.
export async function findFabrics(filters = {}, fetcher = fetch) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(filters)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item != null && item !== '') query.append(name, String(item));
    }
  }
  const response = await fetcher('/api/fabrics?' + query.toString());
  if (!response.ok) throw new Error('Catalogue request failed (' + response.status + ')');
  return response.json();
}
