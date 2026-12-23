
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "audit_log": {
                  Row: {
                    "action": string,"actor_id": string | null,"created_at": string,"details": NonNullable<Json>,"entity_id": string | null,"entity_type": string,"id": string,"reason": string | null,"subject_user_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"entity_id"?: string | null,"entity_type": string,"id"?: string,"reason"?: string | null,"subject_user_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"entity_id"?: string | null,"entity_type"?: string,"id"?: string,"reason"?: string | null,"subject_user_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"categories": {
                  Row: {
                    "created_at": string,"id": string,"image_path": string | null,"is_active": boolean,"name": string,"name_ta": string | null,"parent_id": string | null,"slug": string,"sort_order": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"image_path"?: string | null,"is_active"?: boolean,"name": string,"name_ta"?: string | null,"parent_id"?: string | null,"slug": string,"sort_order"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"image_path"?: string | null,"is_active"?: boolean,"name"?: string,"name_ta"?: string | null,"parent_id"?: string | null,"slug"?: string,"sort_order"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "categories_parent_id_fkey"
      columns: ["parent_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "categories_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"inventory_levels": {
                  Row: {
                    "created_at": string,"id": string,"on_hand": number,"reserved": number,"updated_at": string,"variant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"on_hand"?: number,"reserved"?: number,"updated_at"?: string,"variant_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"on_hand"?: number,"reserved"?: number,"updated_at"?: string,"variant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inventory_levels_variant_id_fkey"
      columns: ["variant_id"]
isOneToOne: true
      referencedRelation: "product_variants"
      referencedColumns: ["id"]
    }
                  ]
                },"product_images": {
                  Row: {
                    "alt_text": string,"created_at": string,"height": number,"id": string,"is_active": boolean,"product_id": string,"sort_order": number,"storage_path": string,"updated_at": string,"updated_by": string | null,"width": number
                  }
                  ComputedFields: never
                  Insert: {
                    "alt_text": string,"created_at"?: string,"height": number,"id"?: string,"is_active"?: boolean,"product_id": string,"sort_order"?: number,"storage_path": string,"updated_at"?: string,"updated_by"?: string | null,"width": number
                  }
                  Update: {
                    "alt_text"?: string,"created_at"?: string,"height"?: number,"id"?: string,"is_active"?: boolean,"product_id"?: string,"sort_order"?: number,"storage_path"?: string,"updated_at"?: string,"updated_by"?: string | null,"width"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_images_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_images_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"product_variants": {
                  Row: {
                    "created_at": string,"id": string,"is_active": boolean,"label": string,"label_ta": string | null,"low_stock_threshold": number,"mrp_paise": number,"price_paise": number,"product_id": string,"sku": string,"sort_order": number,"updated_at": string,"updated_by": string | null,"weight_grams": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"label": string,"label_ta"?: string | null,"low_stock_threshold"?: number,"mrp_paise": number,"price_paise": number,"product_id": string,"sku": string,"sort_order"?: number,"updated_at"?: string,"updated_by"?: string | null,"weight_grams"?: number | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"label"?: string,"label_ta"?: string | null,"low_stock_threshold"?: number,"mrp_paise"?: number,"price_paise"?: number,"product_id"?: string,"sku"?: string,"sort_order"?: number,"updated_at"?: string,"updated_by"?: string | null,"weight_grams"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_variants_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_variants_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"products": {
                  Row: {
                    "category_id": string,"created_at": string,"description": string | null,"id": string,"is_active": boolean,"name": string,"name_ta": string | null,"slug": string,"sort_order": number,"specifications": NonNullable<Json>,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "category_id": string,"created_at"?: string,"description"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"name_ta"?: string | null,"slug": string,"sort_order"?: number,"specifications"?: NonNullable<Json>,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "category_id"?: string,"created_at"?: string,"description"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"name_ta"?: string | null,"slug"?: string,"sort_order"?: number,"specifications"?: NonNullable<Json>,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "products_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "products_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"display_name": string | null,"email": string | null,"id": string,"preferred_locale": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_name"?: string | null,"email"?: string | null,"id": string,"preferred_locale"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"display_name"?: string | null,"email"?: string | null,"id"?: string,"preferred_locale"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"staff_roles": {
                  Row: {
                    "created_at": string,"granted_by": string | null,"id": string,"role": Database["public"]['Enums']["staff_role"],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"granted_by"?: string | null,"id"?: string,"role": Database["public"]['Enums']["staff_role"],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"granted_by"?: string | null,"id"?: string,"role"?: Database["public"]['Enums']["staff_role"],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_roles_granted_by_fkey"
      columns: ["granted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_roles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_movements": {
                  Row: {
                    "actor_id": string | null,"created_at": string,"id": string,"idempotency_key": string | null,"movement_type": Database["public"]['Enums']["stock_movement_type"],"on_hand_after": number,"on_hand_delta": number,"quantity": number,"reason": string | null,"reason_code": string | null,"reference": string | null,"reserved_after": number,"reserved_delta": number,"updated_at": string,"variant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"created_at"?: string,"id"?: string,"idempotency_key"?: string | null,"movement_type": Database["public"]['Enums']["stock_movement_type"],"on_hand_after": number,"on_hand_delta": number,"quantity": number,"reason"?: string | null,"reason_code"?: string | null,"reference"?: string | null,"reserved_after": number,"reserved_delta": number,"updated_at"?: string,"variant_id": string
                  }
                  Update: {
                    "actor_id"?: string | null,"created_at"?: string,"id"?: string,"idempotency_key"?: string | null,"movement_type"?: Database["public"]['Enums']["stock_movement_type"],"on_hand_after"?: number,"on_hand_delta"?: number,"quantity"?: number,"reason"?: string | null,"reason_code"?: string | null,"reference"?: string | null,"reserved_after"?: number,"reserved_delta"?: number,"updated_at"?: string,"variant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_movements_variant_id_fkey"
      columns: ["variant_id"]
isOneToOne: false
      referencedRelation: "product_variants"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "adjust_stock":
{ Args: { "p_delta": number,"p_expected_on_hand": number,"p_idempotency_key": string,"p_note": string,"p_reason_code": string,"p_variant_id": string }; Returns: {
              "available": number,"on_hand": number,"on_hand_delta": number,"replayed": boolean,"reserved": number,"variant_id": string
            }[]
                           },
"admin_low_stock":
{ Args: { "p_limit"?: number,"p_offset"?: number,"p_status"?: Database["public"]['Enums']["stock_status"] }; Returns: {
              "available": number,"label": string,"label_ta": string,"low_count": number,"low_stock_threshold": number,"on_hand": number,"out_count": number,"product_id": string,"product_name": string,"product_name_ta": string,"reserved": number,"sku": string,"stock_status": Database["public"]['Enums']["stock_status"],"total_count": number,"variant_id": string
            }[]
                           },
"admin_products":
{ Args: { "p_active"?: boolean,"p_category_id"?: string,"p_limit"?: number,"p_offset"?: number,"p_q"?: string,"p_stock"?: Database["public"]['Enums']["stock_status"] }; Returns: {
              "active_variant_count": number,"category_id": string,"category_name": string,"category_visible": boolean,"image_path": string,"is_active": boolean,"max_price_paise": number,"min_price_paise": number,"out_of_stock_variant_count": number,"product_id": string,"product_name": string,"product_name_ta": string,"product_slug": string,"stock_status": Database["public"]['Enums']["stock_status"],"total_count": number,"updated_at": string,"variant_count": number
            }[]
                           },
"admin_stock_history":
{ Args: { "p_from"?: string,"p_limit"?: number,"p_offset"?: number,"p_to"?: string,"p_types"?: (Database["public"]['Enums']["stock_movement_type"])[],"p_variant_id": string }; Returns: {
              "actor_email": string,"actor_kind": string,"created_at": string,"movement_id": string,"movement_type": Database["public"]['Enums']["stock_movement_type"],"note": string,"on_hand_after": number,"on_hand_delta": number,"quantity": number,"reason_code": string,"reference": string,"reserved_after": number,"reserved_delta": number,"total_count": number
            }[]
                           },
"admin_stock_variants":
{ Args: { "p_limit"?: number,"p_offset"?: number,"p_q"?: string,"p_stock"?: Database["public"]['Enums']["stock_status"] }; Returns: {
              "available": number,"label": string,"label_ta": string,"low_stock_threshold": number,"on_hand": number,"product_id": string,"product_is_active": boolean,"product_name": string,"product_name_ta": string,"reserved": number,"sku": string,"stock_status": Database["public"]['Enums']["stock_status"],"total_count": number,"variant_id": string,"variant_is_active": boolean
            }[]
                           },
"bulk_price_apply":
{ Args: { "p_apply_to_mrp": boolean,"p_batch_id": string,"p_expected_mrp_paise": (number)[],"p_expected_price_paise": (number)[],"p_mode": string,"p_value": number,"p_variant_ids": (string)[] }; Returns: {
              "changed": boolean,"new_mrp_paise": number,"new_price_paise": number,"old_mrp_paise": number,"old_price_paise": number,"replayed": boolean,"sku": string,"variant_id": string
            }[]
                           },
"bulk_price_preview":
{ Args: { "p_active": boolean,"p_apply_to_mrp": boolean,"p_category_id": string,"p_mode": string,"p_q": string,"p_value": number }; Returns: {
              "changed": boolean,"error_code": string,"label": string,"new_mrp_paise": number,"new_price_paise": number,"old_mrp_paise": number,"old_price_paise": number,"product_id": string,"product_name": string,"sku": string,"total_count": number,"variant_id": string,"variant_is_active": boolean
            }[]
                           },
"catalogue_category_counts":
{ Args: { "p_in_stock_only"?: boolean,"p_max_price_paise"?: number,"p_min_price_paise"?: number,"p_q"?: string }; Returns: {
              "category_id": string,"image_path": string,"name": string,"name_ta": string,"parent_id": string,"product_count": number,"slug": string,"sort_order": number
            }[]
                           },
"catalogue_price_range":
{ Args: { "p_category_slug"?: string,"p_q"?: string }; Returns: {
              "max_price_paise": number,"min_price_paise": number
            }[]
                           },
"catalogue_product":
{ Args: { "p_slug": string }; Returns: Json
                           },
"catalogue_products":
{ Args: { "p_category_slug"?: string,"p_in_stock_only"?: boolean,"p_limit"?: number,"p_max_price_paise"?: number,"p_min_price_paise"?: number,"p_offset"?: number,"p_q"?: string,"p_sort"?: string }; Returns: {
              "category_name": string,"category_slug": string,"image_alt": string,"image_height": number,"image_path": string,"image_width": number,"mrp_paise": number,"name": string,"name_ta": string,"price_paise": number,"product_id": string,"slug": string,"stock_status": Database["public"]['Enums']["stock_status"],"total_count": number,"variant_count": number
            }[]
                           },
"category_visible":
{ Args: { "p_id": string }; Returns: boolean
                           },
"has_role":
{ Args: { "r": Database["public"]['Enums']["staff_role"] }; Returns: boolean
                           },
"health":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"is_catalogue_staff":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_spec_list":
{ Args: { "p": Json }; Returns: boolean
                           },
"is_staff":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"product_visible":
{ Args: { "p_id": string }; Returns: boolean
                           },
"receive_stock":
{ Args: { "p_idempotency_key"?: string,"p_quantity": number,"p_reason": string,"p_reference"?: string,"p_variant_id": string }; Returns: {
              "available": number,"on_hand": number,"quantity": number,"replayed": boolean,"reserved": number,"variant_id": string
            }[]
                           },
"release_stock":
{ Args: { "p_idempotency_key"?: string,"p_lines": Json,"p_reference": string }; Returns: {
              "available": number,"on_hand": number,"quantity": number,"replayed": boolean,"reserved": number,"variant_id": string
            }[]
                           },
"reorder_product_images":
{ Args: { "p_expected_ids": (string)[],"p_new_ids": (string)[],"p_product_id": string }; Returns: undefined
                           },
"reserve_stock":
{ Args: { "p_idempotency_key"?: string,"p_lines": Json,"p_reference": string }; Returns: {
              "available": number,"on_hand": number,"quantity": number,"replayed": boolean,"reserved": number,"variant_id": string
            }[]
                           },
"revoke_staff_role":
{ Args: { "p_id": string,"p_reason": string }; Returns: string
                           },
"stock_ledger_drift":
{ Args: Record<PropertyKey, never>; Returns: {
              "ledger_on_hand": number,"ledger_reserved": number,"on_hand": number,"reserved": number,"variant_id": string
            }[]
                           }
          }
          Enums: {
            "staff_role": "store_admin"|"inventory_operator"|"fulfilment_operator"|"priest_coordinator"|"prohithar","stock_movement_type": "receive"|"reserve"|"release"|"adjust","stock_status": "in_stock"|"low_stock"|"out_of_stock"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "staff_role": ["store_admin", "inventory_operator", "fulfilment_operator", "priest_coordinator", "prohithar"],"stock_movement_type": ["receive", "reserve", "release", "adjust"],"stock_status": ["in_stock", "low_stock", "out_of_stock"]
          }
        }
} as const
