import { Schema } from 'effect'
import { Catalog } from './model'

export const decodeCatalog = Schema.decodeUnknownEffect(Catalog)
