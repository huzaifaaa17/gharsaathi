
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
            "account_deletions": {
                  Row: {
                    "deleted_at": string,"roles": (Database["public"]['Enums']["app_role"])[],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "deleted_at"?: string,"roles"?: (Database["public"]['Enums']["app_role"])[],"user_id": string
                  }
                  Update: {
                    "deleted_at"?: string,"roles"?: (Database["public"]['Enums']["app_role"])[],"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"addresses": {
                  Row: {
                    "address_line": string,"area_id": number | null,"area_name": string,"city_id": number,"created_at": string,"id": string,"is_primary": boolean,"label": string,"landmark": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line": string,"area_id"?: number | null,"area_name": string,"city_id": number,"created_at"?: string,"id"?: string,"is_primary"?: boolean,"label"?: string,"landmark"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "address_line"?: string,"area_id"?: number | null,"area_name"?: string,"city_id"?: number,"created_at"?: string,"id"?: string,"is_primary"?: boolean,"label"?: string,"landmark"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "addresses_area_id_fkey"
      columns: ["area_id"]
isOneToOne: false
      referencedRelation: "areas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "addresses_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"admin_audit_logs": {
                  Row: {
                    "action": string,"admin_id": string | null,"after_data": Json | null,"before_data": Json | null,"created_at": string,"id": number,"reason": string | null,"target_id": string,"target_table": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"admin_id"?: string | null,"after_data"?: Json | null,"before_data"?: Json | null,"created_at"?: string,"id"?: never,"reason"?: string | null,"target_id": string,"target_table": string
                  }
                  Update: {
                    "action"?: string,"admin_id"?: string | null,"after_data"?: Json | null,"before_data"?: Json | null,"created_at"?: string,"id"?: never,"reason"?: string | null,"target_id"?: string,"target_table"?: string
                  }
                  Relationships: [
                    
                  ]
                },"areas": {
                  Row: {
                    "city_id": number,"id": number,"is_active": boolean,"name": string,"name_ur": string | null,"slug": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city_id": number,"id"?: never,"is_active"?: boolean,"name": string,"name_ur"?: string | null,"slug": string
                  }
                  Update: {
                    "city_id"?: number,"id"?: never,"is_active"?: boolean,"name"?: string,"name_ur"?: string | null,"slug"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "areas_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"availability": {
                  Row: {
                    "created_at": string,"end_time": string,"id": string,"provider_id": string,"start_time": string,"weekday": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"end_time": string,"id"?: string,"provider_id": string,"start_time": string,"weekday": number
                  }
                  Update: {
                    "created_at"?: string,"end_time"?: string,"id"?: string,"provider_id"?: string,"start_time"?: string,"weekday"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "availability_provider_id_fkey"
      columns: ["provider_id"]
isOneToOne: false
      referencedRelation: "provider_profiles"
      referencedColumns: ["user_id"]
    }
                  ]
                },"booking_packages": {
                  Row: {
                    "category_id": number,"created_at": string,"customer_id": string,"id": string,"price_pkr": number,"provider_id": string,"service_id": string | null,"session_minutes": number,"sessions_total": number,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category_id": number,"created_at"?: string,"customer_id": string,"id"?: string,"price_pkr": number,"provider_id": string,"service_id"?: string | null,"session_minutes": number,"sessions_total": number,"title": string
                  }
                  Update: {
                    "category_id"?: number,"created_at"?: string,"customer_id"?: string,"id"?: string,"price_pkr"?: number,"provider_id"?: string,"service_id"?: string | null,"session_minutes"?: number,"sessions_total"?: number,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "booking_packages_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "service_categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "booking_packages_service_id_fkey"
      columns: ["service_id"]
isOneToOne: false
      referencedRelation: "provider_services"
      referencedColumns: ["id"]
    }
                  ]
                },"bookings": {
                  Row: {
                    "address_id": string,"area_id": number | null,"area_name": string,"cancellation_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"category_id": number,"city_id": number,"completed_at": string | null,"created_at": string,"customer_id": string,"customer_note": string | null,"dispute_reason": string | null,"during": unknown,"ends_at": string | null,"engagement_type": Database["public"]['Enums']["engagement_type"],"follow_up_of": string | null,"id": string,"package_id": string | null,"payment_status": Database["public"]['Enums']["payment_status"],"payment_updated_at": string | null,"payment_updated_by": string | null,"pricing_unit": Database["public"]['Enums']["pricing_unit"],"proposal_note": string | null,"proposed_at": string | null,"proposed_by": string | null,"proposed_ends_at": string | null,"proposed_starts_at": string | null,"provider_id": string,"provider_note": string | null,"quantity": number,"reminder_sent_at": string | null,"reschedule_count": number,"responded_at": string | null,"response_due_at": string,"service_id": string | null,"starts_at": string,"status": Database["public"]['Enums']["booking_status"],"total_price_pkr": number,"unit_price_pkr": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_id": string,"area_id"?: number | null,"area_name": string,"cancellation_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"category_id": number,"city_id": number,"completed_at"?: string | null,"created_at"?: string,"customer_id": string,"customer_note"?: string | null,"dispute_reason"?: string | null,"during"?: never,"ends_at"?: string | null,"engagement_type": Database["public"]['Enums']["engagement_type"],"follow_up_of"?: string | null,"id"?: string,"package_id"?: string | null,"payment_status"?: Database["public"]['Enums']["payment_status"],"payment_updated_at"?: string | null,"payment_updated_by"?: string | null,"pricing_unit": Database["public"]['Enums']["pricing_unit"],"proposal_note"?: string | null,"proposed_at"?: string | null,"proposed_by"?: string | null,"proposed_ends_at"?: string | null,"proposed_starts_at"?: string | null,"provider_id": string,"provider_note"?: string | null,"quantity": number,"reminder_sent_at"?: string | null,"reschedule_count"?: number,"responded_at"?: string | null,"response_due_at": string,"service_id"?: string | null,"starts_at": string,"status"?: Database["public"]['Enums']["booking_status"],"total_price_pkr": number,"unit_price_pkr": number,"updated_at"?: string
                  }
                  Update: {
                    "address_id"?: string,"area_id"?: number | null,"area_name"?: string,"cancellation_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"category_id"?: number,"city_id"?: number,"completed_at"?: string | null,"created_at"?: string,"customer_id"?: string,"customer_note"?: string | null,"dispute_reason"?: string | null,"during"?: never,"ends_at"?: string | null,"engagement_type"?: Database["public"]['Enums']["engagement_type"],"follow_up_of"?: string | null,"id"?: string,"package_id"?: string | null,"payment_status"?: Database["public"]['Enums']["payment_status"],"payment_updated_at"?: string | null,"payment_updated_by"?: string | null,"pricing_unit"?: Database["public"]['Enums']["pricing_unit"],"proposal_note"?: string | null,"proposed_at"?: string | null,"proposed_by"?: string | null,"proposed_ends_at"?: string | null,"proposed_starts_at"?: string | null,"provider_id"?: string,"provider_note"?: string | null,"quantity"?: number,"reminder_sent_at"?: string | null,"reschedule_count"?: number,"responded_at"?: string | null,"response_due_at"?: string,"service_id"?: string | null,"starts_at"?: string,"status"?: Database["public"]['Enums']["booking_status"],"total_price_pkr"?: number,"unit_price_pkr"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bookings_address_id_fkey"
      columns: ["address_id"]
isOneToOne: false
      referencedRelation: "addresses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bookings_area_id_fkey"
      columns: ["area_id"]
isOneToOne: false
      referencedRelation: "areas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bookings_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "service_categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bookings_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bookings_follow_up_of_fkey"
      columns: ["follow_up_of"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bookings_package_id_fkey"
      columns: ["package_id"]
isOneToOne: false
      referencedRelation: "booking_packages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bookings_service_id_fkey"
      columns: ["service_id"]
isOneToOne: false
      referencedRelation: "provider_services"
      referencedColumns: ["id"]
    }
                  ]
                },"cities": {
                  Row: {
                    "id": number,"is_active": boolean,"name": string,"name_ur": string | null,"slug": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: never,"is_active"?: boolean,"name": string,"name_ur"?: string | null,"slug": string,"sort_order"?: number
                  }
                  Update: {
                    "id"?: never,"is_active"?: boolean,"name"?: string,"name_ur"?: string | null,"slug"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"conversations": {
                  Row: {
                    "created_at": string,"customer_id": string,"customer_last_read_at": string | null,"id": string,"last_message_at": string | null,"last_message_preview": string | null,"last_message_sender_id": string | null,"provider_id": string,"provider_last_read_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"customer_id": string,"customer_last_read_at"?: string | null,"id"?: string,"last_message_at"?: string | null,"last_message_preview"?: string | null,"last_message_sender_id"?: string | null,"provider_id": string,"provider_last_read_at"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"customer_id"?: string,"customer_last_read_at"?: string | null,"id"?: string,"last_message_at"?: string | null,"last_message_preview"?: string | null,"last_message_sender_id"?: string | null,"provider_id"?: string,"provider_last_read_at"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"credential_events": {
                  Row: {
                    "actor_id": string | null,"created_at": string,"credential_id": string,"event": string,"id": number,"note": string | null,"provider_id": string,"snapshot": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"created_at"?: string,"credential_id": string,"event": string,"id"?: never,"note"?: string | null,"provider_id": string,"snapshot": NonNullable<Json>
                  }
                  Update: {
                    "actor_id"?: string | null,"created_at"?: string,"credential_id"?: string,"event"?: string,"id"?: never,"note"?: string | null,"provider_id"?: string,"snapshot"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"employment_details": {
                  Row: {
                    "accommodation_provided": boolean,"annual_leave_days": number,"booking_id": string,"created_at": string,"customer_agreed_at": string,"daily_end_time": string | null,"daily_start_time": string | null,"duties": string,"end_date": string | null,"food_details": string | null,"job_application_id": string | null,"meals_provided": boolean,"monthly_salary_pkr": number,"notice_given_at": string | null,"notice_period_days": number,"provider_agreed_at": string | null,"room_details": string | null,"start_date": string,"terminated_by": string | null,"termination_reason": string | null,"trial_period_days": number,"updated_at": string,"weekly_holiday": number | null,"working_days": (number)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "accommodation_provided"?: boolean,"annual_leave_days"?: number,"booking_id": string,"created_at"?: string,"customer_agreed_at"?: string,"daily_end_time"?: string | null,"daily_start_time"?: string | null,"duties": string,"end_date"?: string | null,"food_details"?: string | null,"job_application_id"?: string | null,"meals_provided"?: boolean,"monthly_salary_pkr": number,"notice_given_at"?: string | null,"notice_period_days"?: number,"provider_agreed_at"?: string | null,"room_details"?: string | null,"start_date": string,"terminated_by"?: string | null,"termination_reason"?: string | null,"trial_period_days"?: number,"updated_at"?: string,"weekly_holiday"?: number | null,"working_days": (number)[]
                  }
                  Update: {
                    "accommodation_provided"?: boolean,"annual_leave_days"?: number,"booking_id"?: string,"created_at"?: string,"customer_agreed_at"?: string,"daily_end_time"?: string | null,"daily_start_time"?: string | null,"duties"?: string,"end_date"?: string | null,"food_details"?: string | null,"job_application_id"?: string | null,"meals_provided"?: boolean,"monthly_salary_pkr"?: number,"notice_given_at"?: string | null,"notice_period_days"?: number,"provider_agreed_at"?: string | null,"room_details"?: string | null,"start_date"?: string,"terminated_by"?: string | null,"termination_reason"?: string | null,"trial_period_days"?: number,"updated_at"?: string,"weekly_holiday"?: number | null,"working_days"?: (number)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "employment_details_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: true
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employment_details_job_application_id_fkey"
      columns: ["job_application_id"]
isOneToOne: false
      referencedRelation: "job_applications"
      referencedColumns: ["id"]
    }
                  ]
                },"favourites": {
                  Row: {
                    "created_at": string,"provider_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"provider_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"provider_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "favourites_provider_id_fkey"
      columns: ["provider_id"]
isOneToOne: false
      referencedRelation: "provider_profiles"
      referencedColumns: ["user_id"]
    }
                  ]
                },"healthcare_specialties": {
                  Row: {
                    "name": string,"role": Database["public"]['Enums']["app_role"],"slug": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "name": string,"role": Database["public"]['Enums']["app_role"],"slug": string,"sort_order"?: number
                  }
                  Update: {
                    "name"?: string,"role"?: Database["public"]['Enums']["app_role"],"slug"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"identity_verifications": {
                  Row: {
                    "cnic_back_path": string,"cnic_front_path": string,"cnic_masked": string,"consent_given_at": string,"consent_version": string,"full_legal_name": string,"photo_path": string,"rejection_reason": Database["public"]['Enums']["identity_rejection_reason"] | null,"residential_address_id": string,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"status": Database["public"]['Enums']["verification_status"],"submission_count": number,"submitted_at": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cnic_back_path": string,"cnic_front_path": string,"cnic_masked": string,"consent_given_at": string,"consent_version": string,"full_legal_name": string,"photo_path": string,"rejection_reason"?: Database["public"]['Enums']["identity_rejection_reason"] | null,"residential_address_id": string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["verification_status"],"submission_count"?: number,"submitted_at"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "cnic_back_path"?: string,"cnic_front_path"?: string,"cnic_masked"?: string,"consent_given_at"?: string,"consent_version"?: string,"full_legal_name"?: string,"photo_path"?: string,"rejection_reason"?: Database["public"]['Enums']["identity_rejection_reason"] | null,"residential_address_id"?: string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["verification_status"],"submission_count"?: number,"submitted_at"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "identity_verifications_residential_address_id_fkey"
      columns: ["residential_address_id"]
isOneToOne: false
      referencedRelation: "addresses"
      referencedColumns: ["id"]
    }
                  ]
                },"job_applications": {
                  Row: {
                    "booking_id": string | null,"cover_note": string | null,"created_at": string,"expected_salary_pkr": number | null,"id": string,"job_id": string,"status": Database["public"]['Enums']["job_application_status"],"updated_at": string,"worker_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_id"?: string | null,"cover_note"?: string | null,"created_at"?: string,"expected_salary_pkr"?: number | null,"id"?: string,"job_id": string,"status"?: Database["public"]['Enums']["job_application_status"],"updated_at"?: string,"worker_id": string
                  }
                  Update: {
                    "booking_id"?: string | null,"cover_note"?: string | null,"created_at"?: string,"expected_salary_pkr"?: number | null,"id"?: string,"job_id"?: string,"status"?: Database["public"]['Enums']["job_application_status"],"updated_at"?: string,"worker_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_applications_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_applications_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "job_posts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_applications_worker_id_fkey"
      columns: ["worker_id"]
isOneToOne: false
      referencedRelation: "provider_profiles"
      referencedColumns: ["user_id"]
    }
                  ]
                },"job_posts": {
                  Row: {
                    "accommodation_provided": boolean,"area_name": string,"category_ids": (number)[],"city_id": number,"created_at": string,"customer_id": string,"daily_end_time": string | null,"daily_start_time": string | null,"duration_months": number | null,"engagement_type": Database["public"]['Enums']["engagement_type"],"food_details": string | null,"id": string,"meals_provided": boolean,"monthly_salary_pkr": number,"responsibilities": string,"room_details": string | null,"start_date": string,"status": Database["public"]['Enums']["job_post_status"],"title": string,"updated_at": string,"weekly_holiday": number | null,"working_days": (number)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "accommodation_provided"?: boolean,"area_name": string,"category_ids": (number)[],"city_id": number,"created_at"?: string,"customer_id": string,"daily_end_time"?: string | null,"daily_start_time"?: string | null,"duration_months"?: number | null,"engagement_type": Database["public"]['Enums']["engagement_type"],"food_details"?: string | null,"id"?: string,"meals_provided"?: boolean,"monthly_salary_pkr": number,"responsibilities": string,"room_details"?: string | null,"start_date": string,"status"?: Database["public"]['Enums']["job_post_status"],"title": string,"updated_at"?: string,"weekly_holiday"?: number | null,"working_days": (number)[]
                  }
                  Update: {
                    "accommodation_provided"?: boolean,"area_name"?: string,"category_ids"?: (number)[],"city_id"?: number,"created_at"?: string,"customer_id"?: string,"daily_end_time"?: string | null,"daily_start_time"?: string | null,"duration_months"?: number | null,"engagement_type"?: Database["public"]['Enums']["engagement_type"],"food_details"?: string | null,"id"?: string,"meals_provided"?: boolean,"monthly_salary_pkr"?: number,"responsibilities"?: string,"room_details"?: string | null,"start_date"?: string,"status"?: Database["public"]['Enums']["job_post_status"],"title"?: string,"updated_at"?: string,"weekly_holiday"?: number | null,"working_days"?: (number)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_posts_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"message_attachments": {
                  Row: {
                    "conversation_id": string,"created_at": string,"file_name": string,"id": number,"message_id": number,"mime_type": string,"size_bytes": number,"storage_path": string,"uploader_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conversation_id": string,"created_at"?: string,"file_name": string,"id"?: never,"message_id": number,"mime_type": string,"size_bytes": number,"storage_path": string,"uploader_id": string
                  }
                  Update: {
                    "conversation_id"?: string,"created_at"?: string,"file_name"?: string,"id"?: never,"message_id"?: number,"mime_type"?: string,"size_bytes"?: number,"storage_path"?: string,"uploader_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "message_attachments_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "message_attachments_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["id"]
    }
                  ]
                },"messages": {
                  Row: {
                    "attachment_count": number,"body": string,"conversation_id": string,"created_at": string,"id": number,"sender_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attachment_count"?: number,"body": string,"conversation_id": string,"created_at"?: string,"id"?: never,"sender_id": string
                  }
                  Update: {
                    "attachment_count"?: number,"body"?: string,"conversation_id"?: string,"created_at"?: string,"id"?: never,"sender_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "messages_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id"]
    }
                  ]
                },"notifications": {
                  Row: {
                    "body": string | null,"created_at": string,"data": NonNullable<Json>,"id": number,"link": string | null,"read_at": string | null,"title": string,"type": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"created_at"?: string,"data"?: NonNullable<Json>,"id"?: never,"link"?: string | null,"read_at"?: string | null,"title": string,"type": string,"user_id": string
                  }
                  Update: {
                    "body"?: string | null,"created_at"?: string,"data"?: NonNullable<Json>,"id"?: never,"link"?: string | null,"read_at"?: string | null,"title"?: string,"type"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"police_verifications": {
                  Row: {
                    "application_reference": string | null,"applied_on": string | null,"authority": string | null,"confirmation_method": string | null,"district": string | null,"document_path": string | null,"expires_on": string | null,"provider_id": string,"reference_number": string | null,"rejection_reason": Database["public"]['Enums']["police_rejection_reason"] | null,"request_note": string | null,"requested_at": string,"requested_by": string | null,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"status": Database["public"]['Enums']["police_verification_status"],"submission_count": number,"submitted_at": string | null,"updated_at": string,"verified_on": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "application_reference"?: string | null,"applied_on"?: string | null,"authority"?: string | null,"confirmation_method"?: string | null,"district"?: string | null,"document_path"?: string | null,"expires_on"?: string | null,"provider_id": string,"reference_number"?: string | null,"rejection_reason"?: Database["public"]['Enums']["police_rejection_reason"] | null,"request_note"?: string | null,"requested_at"?: string,"requested_by"?: string | null,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["police_verification_status"],"submission_count"?: number,"submitted_at"?: string | null,"updated_at"?: string,"verified_on"?: string | null
                  }
                  Update: {
                    "application_reference"?: string | null,"applied_on"?: string | null,"authority"?: string | null,"confirmation_method"?: string | null,"district"?: string | null,"document_path"?: string | null,"expires_on"?: string | null,"provider_id"?: string,"reference_number"?: string | null,"rejection_reason"?: Database["public"]['Enums']["police_rejection_reason"] | null,"request_note"?: string | null,"requested_at"?: string,"requested_by"?: string | null,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["police_verification_status"],"submission_count"?: number,"submitted_at"?: string | null,"updated_at"?: string,"verified_on"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "police_verifications_provider_id_fkey"
      columns: ["provider_id"]
isOneToOne: true
      referencedRelation: "provider_profiles"
      referencedColumns: ["user_id"]
    }
                  ]
                },"professional_credentials": {
                  Row: {
                    "created_at": string,"credential_type": Database["public"]['Enums']["credential_type"],"document_path": string | null,"experience_years": number | null,"expires_on": string | null,"id": string,"institution": string | null,"issued_on": string | null,"issuing_body": string | null,"provider_id": string,"qualification_level": Database["public"]['Enums']["qualification_level"] | null,"reference_name": string | null,"reference_phone": string | null,"reference_relationship": string | null,"registration_number": string | null,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"specialties": (string)[],"status": Database["public"]['Enums']["verification_status"],"submission_count": number,"submitted_at": string,"supporting_document_paths": (string)[],"title": string,"updated_at": string,"verification_method": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"credential_type": Database["public"]['Enums']["credential_type"],"document_path"?: string | null,"experience_years"?: number | null,"expires_on"?: string | null,"id"?: string,"institution"?: string | null,"issued_on"?: string | null,"issuing_body"?: string | null,"provider_id": string,"qualification_level"?: Database["public"]['Enums']["qualification_level"] | null,"reference_name"?: string | null,"reference_phone"?: string | null,"reference_relationship"?: string | null,"registration_number"?: string | null,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"specialties"?: (string)[],"status"?: Database["public"]['Enums']["verification_status"],"submission_count"?: number,"submitted_at"?: string,"supporting_document_paths"?: (string)[],"title": string,"updated_at"?: string,"verification_method"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"credential_type"?: Database["public"]['Enums']["credential_type"],"document_path"?: string | null,"experience_years"?: number | null,"expires_on"?: string | null,"id"?: string,"institution"?: string | null,"issued_on"?: string | null,"issuing_body"?: string | null,"provider_id"?: string,"qualification_level"?: Database["public"]['Enums']["qualification_level"] | null,"reference_name"?: string | null,"reference_phone"?: string | null,"reference_relationship"?: string | null,"registration_number"?: string | null,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"specialties"?: (string)[],"status"?: Database["public"]['Enums']["verification_status"],"submission_count"?: number,"submitted_at"?: string,"supporting_document_paths"?: (string)[],"title"?: string,"updated_at"?: string,"verification_method"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "professional_credentials_provider_id_fkey"
      columns: ["provider_id"]
isOneToOne: false
      referencedRelation: "provider_profiles"
      referencedColumns: ["user_id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "area_id": number | null,"area_name": string | null,"avatar_path": string | null,"city_id": number | null,"created_at": string,"deleted_at": string | null,"display_name": string,"id": string,"locale": Database["public"]['Enums']["app_locale"],"suspended_at": string | null,"suspended_until": string | null,"suspension_reason": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "area_id"?: number | null,"area_name"?: string | null,"avatar_path"?: string | null,"city_id"?: number | null,"created_at"?: string,"deleted_at"?: string | null,"display_name": string,"id": string,"locale"?: Database["public"]['Enums']["app_locale"],"suspended_at"?: string | null,"suspended_until"?: string | null,"suspension_reason"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "area_id"?: number | null,"area_name"?: string | null,"avatar_path"?: string | null,"city_id"?: number | null,"created_at"?: string,"deleted_at"?: string | null,"display_name"?: string,"id"?: string,"locale"?: Database["public"]['Enums']["app_locale"],"suspended_at"?: string | null,"suspended_until"?: string | null,"suspension_reason"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_area_id_fkey"
      columns: ["area_id"]
isOneToOne: false
      referencedRelation: "areas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "profiles_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    }
                  ]
                },"provider_calendar_signals": {
                  Row: {
                    "changed_at": string,"provider_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_at"?: string,"provider_id": string
                  }
                  Update: {
                    "changed_at"?: string,"provider_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "provider_calendar_signals_provider_id_fkey"
      columns: ["provider_id"]
isOneToOne: true
      referencedRelation: "provider_profiles"
      referencedColumns: ["user_id"]
    }
                  ]
                },"provider_profiles": {
                  Row: {
                    "accepts_live_in": boolean,"accepts_permanent": boolean,"bio": string | null,"created_at": string,"gender": Database["public"]['Enums']["provider_gender"] | null,"headline": string,"is_listed": boolean,"languages": (string)[],"listed_at": string | null,"listing_block_reason": string | null,"listing_blocked_at": string | null,"rating_avg": number,"rating_count": number,"updated_at": string,"user_id": string,"years_experience": number
                  }
                  ComputedFields: never
                  Insert: {
                    "accepts_live_in"?: boolean,"accepts_permanent"?: boolean,"bio"?: string | null,"created_at"?: string,"gender"?: Database["public"]['Enums']["provider_gender"] | null,"headline"?: string,"is_listed"?: boolean,"languages"?: (string)[],"listed_at"?: string | null,"listing_block_reason"?: string | null,"listing_blocked_at"?: string | null,"rating_avg"?: number,"rating_count"?: number,"updated_at"?: string,"user_id": string,"years_experience"?: number
                  }
                  Update: {
                    "accepts_live_in"?: boolean,"accepts_permanent"?: boolean,"bio"?: string | null,"created_at"?: string,"gender"?: Database["public"]['Enums']["provider_gender"] | null,"headline"?: string,"is_listed"?: boolean,"languages"?: (string)[],"listed_at"?: string | null,"listing_block_reason"?: string | null,"listing_blocked_at"?: string | null,"rating_avg"?: number,"rating_count"?: number,"updated_at"?: string,"user_id"?: string,"years_experience"?: number
                  }
                  Relationships: [
                    
                  ]
                },"provider_services": {
                  Row: {
                    "admin_disabled_at": string | null,"admin_disabled_reason": string | null,"category_id": number,"created_at": string,"description": string | null,"engagement_type": Database["public"]['Enums']["engagement_type"],"id": string,"is_active": boolean,"package_sessions": number | null,"price_pkr": number,"pricing_unit": Database["public"]['Enums']["pricing_unit"],"provider_id": string,"session_minutes": number | null,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "admin_disabled_at"?: string | null,"admin_disabled_reason"?: string | null,"category_id": number,"created_at"?: string,"description"?: string | null,"engagement_type"?: Database["public"]['Enums']["engagement_type"],"id"?: string,"is_active"?: boolean,"package_sessions"?: number | null,"price_pkr": number,"pricing_unit": Database["public"]['Enums']["pricing_unit"],"provider_id": string,"session_minutes"?: number | null,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "admin_disabled_at"?: string | null,"admin_disabled_reason"?: string | null,"category_id"?: number,"created_at"?: string,"description"?: string | null,"engagement_type"?: Database["public"]['Enums']["engagement_type"],"id"?: string,"is_active"?: boolean,"package_sessions"?: number | null,"price_pkr"?: number,"pricing_unit"?: Database["public"]['Enums']["pricing_unit"],"provider_id"?: string,"session_minutes"?: number | null,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "provider_services_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "service_categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "provider_services_provider_id_fkey"
      columns: ["provider_id"]
isOneToOne: false
      referencedRelation: "provider_profiles"
      referencedColumns: ["user_id"]
    }
                  ]
                },"reports": {
                  Row: {
                    "admin_note": string | null,"booking_id": string | null,"created_at": string,"details": string,"handled_at": string | null,"handled_by": string | null,"id": string,"message_id": number | null,"reason": Database["public"]['Enums']["report_reason"],"reported_user_id": string | null,"reporter_id": string,"review_id": string | null,"status": Database["public"]['Enums']["report_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "admin_note"?: string | null,"booking_id"?: string | null,"created_at"?: string,"details": string,"handled_at"?: string | null,"handled_by"?: string | null,"id"?: string,"message_id"?: number | null,"reason": Database["public"]['Enums']["report_reason"],"reported_user_id"?: string | null,"reporter_id": string,"review_id"?: string | null,"status"?: Database["public"]['Enums']["report_status"],"updated_at"?: string
                  }
                  Update: {
                    "admin_note"?: string | null,"booking_id"?: string | null,"created_at"?: string,"details"?: string,"handled_at"?: string | null,"handled_by"?: string | null,"id"?: string,"message_id"?: number | null,"reason"?: Database["public"]['Enums']["report_reason"],"reported_user_id"?: string | null,"reporter_id"?: string,"review_id"?: string | null,"status"?: Database["public"]['Enums']["report_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reports_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reports_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reports_review_id_fkey"
      columns: ["review_id"]
isOneToOne: false
      referencedRelation: "reviews"
      referencedColumns: ["id"]
    }
                  ]
                },"reviews": {
                  Row: {
                    "booking_id": string,"comment": string | null,"created_at": string,"customer_id": string,"hidden_reason": string | null,"id": string,"is_hidden": boolean,"provider_id": string,"provider_replied_at": string | null,"provider_reply": string | null,"rating": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_id": string,"comment"?: string | null,"created_at"?: string,"customer_id": string,"hidden_reason"?: string | null,"id"?: string,"is_hidden"?: boolean,"provider_id": string,"provider_replied_at"?: string | null,"provider_reply"?: string | null,"rating": number,"updated_at"?: string
                  }
                  Update: {
                    "booking_id"?: string,"comment"?: string | null,"created_at"?: string,"customer_id"?: string,"hidden_reason"?: string | null,"id"?: string,"is_hidden"?: boolean,"provider_id"?: string,"provider_replied_at"?: string | null,"provider_reply"?: string | null,"rating"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reviews_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: true
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    }
                  ]
                },"seeker_profiles": {
                  Row: {
                    "care_notes": string | null,"created_at": string,"has_children": boolean,"has_elderly": boolean,"has_pets": boolean,"household_size": number | null,"preferred_languages": (string)[],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "care_notes"?: string | null,"created_at"?: string,"has_children"?: boolean,"has_elderly"?: boolean,"has_pets"?: boolean,"household_size"?: number | null,"preferred_languages"?: (string)[],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "care_notes"?: string | null,"created_at"?: string,"has_children"?: boolean,"has_elderly"?: boolean,"has_pets"?: boolean,"household_size"?: number | null,"preferred_languages"?: (string)[],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"service_categories": {
                  Row: {
                    "allowed_engagements": (Database["public"]['Enums']["engagement_type"])[],"allowed_pricing": (Database["public"]['Enums']["pricing_unit"])[],"allowed_roles": (Database["public"]['Enums']["app_role"])[],"created_at": string,"description": string | null,"icon": string | null,"id": number,"is_active": boolean,"is_healthcare": boolean,"name": string,"name_ur": string | null,"police_verification_recommended": boolean,"required_credentials": (Database["public"]['Enums']["credential_type"])[],"slug": string,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "allowed_engagements"?: (Database["public"]['Enums']["engagement_type"])[],"allowed_pricing"?: (Database["public"]['Enums']["pricing_unit"])[],"allowed_roles": (Database["public"]['Enums']["app_role"])[],"created_at"?: string,"description"?: string | null,"icon"?: string | null,"id"?: never,"is_active"?: boolean,"is_healthcare"?: boolean,"name": string,"name_ur"?: string | null,"police_verification_recommended"?: boolean,"required_credentials"?: (Database["public"]['Enums']["credential_type"])[],"slug": string,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "allowed_engagements"?: (Database["public"]['Enums']["engagement_type"])[],"allowed_pricing"?: (Database["public"]['Enums']["pricing_unit"])[],"allowed_roles"?: (Database["public"]['Enums']["app_role"])[],"created_at"?: string,"description"?: string | null,"icon"?: string | null,"id"?: never,"is_active"?: boolean,"is_healthcare"?: boolean,"name"?: string,"name_ur"?: string | null,"police_verification_recommended"?: boolean,"required_credentials"?: (Database["public"]['Enums']["credential_type"])[],"slug"?: string,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"time_off": {
                  Row: {
                    "created_at": string,"ends_at": string,"id": string,"period": unknown,"provider_id": string,"reason": string | null,"starts_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"ends_at": string,"id"?: string,"period"?: never,"provider_id": string,"reason"?: string | null,"starts_at": string
                  }
                  Update: {
                    "created_at"?: string,"ends_at"?: string,"id"?: string,"period"?: never,"provider_id"?: string,"reason"?: string | null,"starts_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "time_off_provider_id_fkey"
      columns: ["provider_id"]
isOneToOne: false
      referencedRelation: "provider_profiles"
      referencedColumns: ["user_id"]
    }
                  ]
                },"user_blocks": {
                  Row: {
                    "blocked_id": string,"blocker_id": string,"created_at": string,"reason": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "blocked_id": string,"blocker_id": string,"created_at"?: string,"reason"?: string | null
                  }
                  Update: {
                    "blocked_id"?: string,"blocker_id"?: string,"created_at"?: string,"reason"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"user_private": {
                  Row: {
                    "created_at": string,"full_legal_name": string | null,"phone": string | null,"phone_verified_at": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"full_legal_name"?: string | null,"phone"?: string | null,"phone_verified_at"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"full_legal_name"?: string | null,"phone"?: string | null,"phone_verified_at"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"user_roles": {
                  Row: {
                    "granted_at": string,"granted_by": string | null,"role": Database["public"]['Enums']["app_role"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "granted_at"?: string,"granted_by"?: string | null,"role": Database["public"]['Enums']["app_role"],"user_id": string
                  }
                  Update: {
                    "granted_at"?: string,"granted_by"?: string | null,"role"?: Database["public"]['Enums']["app_role"],"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "admin_cancel_booking":
{ Args: { "p_booking_id": string,"p_reason": string }; Returns: undefined
                           },
"admin_delete_account":
{ Args: { "p_confirm_name": string,"p_reason": string,"p_user_id": string }; Returns: {
              "bucket_id": string,"path": string
            }[]
                           },
"admin_list_users":
{ Args: { "p_limit"?: number,"p_offset"?: number,"p_role"?: Database["public"]['Enums']["app_role"],"p_search"?: string,"p_status"?: string,"p_user_id"?: string }; Returns: {
              "created_at": string,"deleted_at": string,"display_name": string,"email": string,"id": string,"identity_status": Database["public"]['Enums']["verification_status"],"is_suspended": boolean,"last_sign_in_at": string,"phone": string,"roles": (Database["public"]['Enums']["app_role"])[],"suspended_at": string,"suspended_until": string,"suspension_reason": string,"total_count": number
            }[]
                           },
"admin_log_document_access":
{ Args: { "p_kind": string,"p_target_id": string,"p_target_table": string }; Returns: undefined
                           },
"admin_platform_stats":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_request_police_verification":
{ Args: { "p_note"?: string,"p_provider_id": string }; Returns: undefined
                           },
"admin_reveal_cnic":
{ Args: { "p_user_id": string }; Returns: string
                           },
"admin_review_credential":
{ Args: { "p_credential_id": string,"p_decision": Database["public"]['Enums']["verification_status"],"p_note"?: string,"p_verification_method"?: string }; Returns: undefined
                           },
"admin_review_identity":
{ Args: { "p_decision": Database["public"]['Enums']["verification_status"],"p_note"?: string,"p_reason"?: Database["public"]['Enums']["identity_rejection_reason"],"p_user_id": string }; Returns: undefined
                           },
"admin_review_police_verification":
{ Args: { "p_confirmation_method"?: string,"p_decision": Database["public"]['Enums']["police_verification_status"],"p_expires_on"?: string,"p_note"?: string,"p_provider_id": string,"p_rejection_reason"?: Database["public"]['Enums']["police_rejection_reason"] }; Returns: undefined
                           },
"admin_revoke_identity":
{ Args: { "p_reason": string,"p_user_id": string }; Returns: undefined
                           },
"admin_set_listing_blocked":
{ Args: { "p_block": boolean,"p_provider_id": string,"p_reason": string }; Returns: undefined
                           },
"admin_set_payment_status":
{ Args: { "p_booking_id": string,"p_reason": string,"p_status": Database["public"]['Enums']["payment_status"] }; Returns: undefined
                           },
"admin_set_review_hidden":
{ Args: { "p_hidden": boolean,"p_reason": string,"p_review_id": string }; Returns: undefined
                           },
"admin_set_role":
{ Args: { "p_grant": boolean,"p_reason"?: string,"p_role": Database["public"]['Enums']["app_role"],"p_user_id": string }; Returns: undefined
                           },
"admin_set_service_disabled":
{ Args: { "p_disable": boolean,"p_reason": string,"p_service_id": string }; Returns: undefined
                           },
"admin_set_suspended":
{ Args: { "p_reason": string,"p_suspend": boolean,"p_until"?: string,"p_user_id": string }; Returns: undefined
                           },
"admin_update_report":
{ Args: { "p_note": string,"p_report_id": string,"p_status": Database["public"]['Enums']["report_status"] }; Returns: undefined
                           },
"apply_to_job":
{ Args: { "p_cover_note"?: string,"p_expected_salary"?: number,"p_job_id": string }; Returns: string
                           },
"block_user":
{ Args: { "p_reason"?: string,"p_user_id": string }; Returns: undefined
                           },
"can_contact":
{ Args: { "p_other": string }; Returns: boolean
                           },
"cancel_booking":
{ Args: { "p_booking_id": string,"p_reason": string }; Returns: undefined
                           },
"cancel_package":
{ Args: { "p_package_id": string,"p_reason": string }; Returns: number
                           },
"close_job_post":
{ Args: { "p_job_id": string }; Returns: undefined
                           },
"complete_booking":
{ Args: { "p_booking_id": string }; Returns: undefined
                           },
"create_booking":
{ Args: { "p_address_id": string,"p_note"?: string,"p_quantity": number,"p_service_id": string,"p_starts_at": string }; Returns: string
                           },
"create_employment_request":
{ Args: { "p_accommodation": boolean,"p_address_id": string,"p_annual_leave_days"?: number,"p_daily_end_time": string,"p_daily_start_time": string,"p_duties": string,"p_end_date": string,"p_food_details"?: string,"p_meals": boolean,"p_note"?: string,"p_notice_period_days": number,"p_room_details"?: string,"p_service_id": string,"p_start_date": string,"p_trial_period_days": number,"p_weekly_holiday"?: number,"p_working_days": (number)[] }; Returns: string
                           },
"create_package_booking":
{ Args: { "p_address_id": string,"p_note"?: string,"p_service_id": string,"p_session_starts": (string)[] }; Returns: string
                           },
"delete_my_account":
{ Args: { "p_confirm": string }; Returns: {
              "bucket_id": string,"path": string
            }[]
                           },
"expire_stale_bookings":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"get_account_status":
{ Args: { "p_user_id": string }; Returns: string
                           },
"get_my_blocks":
{ Args: Record<PropertyKey, never>; Returns: {
              "blocked_at": string,"display_name": string,"user_id": string
            }[]
                           },
"get_provider_badges":
{ Args: { "p_provider_id": string }; Returns: {
              "identity_verified": boolean,"police_verified": boolean,"verified_credentials": (Database["public"]['Enums']["credential_type"])[]
            }[]
                           },
"get_provider_busy_periods":
{ Args: { "p_from": string,"p_provider_id": string,"p_to": string }; Returns: {
              "ends_at": string,"starts_at": string
            }[]
                           },
"get_provider_credentials":
{ Args: { "p_provider_id": string }; Returns: {
              "completed_year": number,"credential_type": Database["public"]['Enums']["credential_type"],"experience_years": number,"institution": string,"issuing_body": string,"qualification_level": Database["public"]['Enums']["qualification_level"],"specialties": (string)[],"title": string,"verified_at": string
            }[]
                           },
"get_unread_counts":
{ Args: Record<PropertyKey, never>; Returns: {
              "conversation_id": string,"unread": number
            }[]
                           },
"give_employment_notice":
{ Args: { "p_booking_id": string,"p_last_day": string,"p_reason": string }; Returns: undefined
                           },
"is_provider_free":
{ Args: { "p_minutes": number,"p_provider_id": string,"p_starts_at": string }; Returns: boolean
                           },
"list_job_applicants":
{ Args: { "p_job_id": string }; Returns: {
              "accepts_live_in": boolean,"application_id": string,"applied_at": string,"avatar_path": string,"booking_id": string,"cover_note": string,"display_name": string,"expected_salary_pkr": number,"headline": string,"identity_verified": boolean,"police_verified": boolean,"rating_avg": number,"rating_count": number,"status": Database["public"]['Enums']["job_application_status"],"worker_id": string,"years_experience": number
            }[]
                           },
"list_my_job_applications":
{ Args: Record<PropertyKey, never>; Returns: {
              "application_id": string,"applied_at": string,"area_name": string,"booking_id": string,"city_name": string,"engagement_type": Database["public"]['Enums']["engagement_type"],"job_id": string,"job_status": Database["public"]['Enums']["job_post_status"],"monthly_salary_pkr": number,"start_date": string,"status": Database["public"]['Enums']["job_application_status"],"title": string
            }[]
                           },
"list_open_jobs":
{ Args: { "p_category_id"?: number,"p_city_id"?: number,"p_engagement_type"?: Database["public"]['Enums']["engagement_type"],"p_limit"?: number,"p_min_salary"?: number,"p_offset"?: number }; Returns: {
              "accommodation_provided": boolean,"area_name": string,"category_ids": (number)[],"city_name": string,"daily_end_time": string,"daily_start_time": string,"duration_months": number,"engagement_type": Database["public"]['Enums']["engagement_type"],"food_details": string,"id": string,"meals_provided": boolean,"monthly_salary_pkr": number,"my_application_status": Database["public"]['Enums']["job_application_status"],"posted_at": string,"responsibilities": string,"room_details": string,"start_date": string,"title": string,"total_count": number,"weekly_holiday": number,"working_days": (number)[]
            }[]
                           },
"make_job_offer":
{ Args: { "p_address_id": string,"p_application_id": string,"p_monthly_salary"?: number,"p_note"?: string,"p_start_date"?: string }; Returns: string
                           },
"mark_conversation_read":
{ Args: { "p_conversation_id": string }; Returns: undefined
                           },
"mark_police_application_filed":
{ Args: { "p_application_reference": string,"p_applied_on": string,"p_authority": string,"p_district": string }; Returns: Database["public"]['Enums']["police_verification_status"]
                           },
"propose_reschedule":
{ Args: { "p_booking_id": string,"p_new_starts_at": string,"p_note"?: string }; Returns: string
                           },
"remove_my_role":
{ Args: { "p_role": Database["public"]['Enums']["app_role"] }; Returns: undefined
                           },
"reply_to_review":
{ Args: { "p_reply": string,"p_review_id": string }; Returns: undefined
                           },
"request_follow_up":
{ Args: { "p_booking_id": string,"p_note"?: string,"p_starts_at": string }; Returns: string
                           },
"request_police_verification":
{ Args: Record<PropertyKey, never>; Returns: Database["public"]['Enums']["police_verification_status"]
                           },
"request_role":
{ Args: { "p_role": Database["public"]['Enums']["app_role"] }; Returns: undefined
                           },
"respond_to_booking":
{ Args: { "p_accept": boolean,"p_booking_id": string,"p_note"?: string }; Returns: Database["public"]['Enums']["booking_status"]
                           },
"respond_to_reschedule":
{ Args: { "p_accept": boolean,"p_booking_id": string }; Returns: string
                           },
"save_job_post":
{ Args: { "p_accommodation": boolean,"p_area_name": string,"p_category_ids": (number)[],"p_city_id": number,"p_daily_end_time": string,"p_daily_start_time": string,"p_duration_months": number,"p_engagement_type": Database["public"]['Enums']["engagement_type"],"p_food_details": string,"p_id": string,"p_meals": boolean,"p_monthly_salary": number,"p_responsibilities": string,"p_room_details": string,"p_start_date": string,"p_title": string,"p_weekly_holiday": number,"p_working_days": (number)[] }; Returns: string
                           },
"search_providers":
{ Args: { "p_area"?: string,"p_available_at"?: string,"p_category_slug"?: string,"p_city_id"?: number,"p_duration_minutes"?: number,"p_limit"?: number,"p_live_in"?: boolean,"p_max_price"?: number,"p_min_experience"?: number,"p_min_price"?: number,"p_min_rating"?: number,"p_offset"?: number,"p_permanent"?: boolean,"p_police_verified"?: boolean,"p_pricing_unit"?: Database["public"]['Enums']["pricing_unit"],"p_qualified"?: boolean,"p_section"?: string,"p_sort"?: string }; Returns: {
              "accepts_live_in": boolean,"accepts_permanent": boolean,"area_name": string,"avatar_path": string,"category_slugs": (string)[],"city_name": string,"display_name": string,"headline": string,"identity_verified": boolean,"min_price_pkr": number,"min_price_unit": Database["public"]['Enums']["pricing_unit"],"police_verified": boolean,"provider_id": string,"qualified": boolean,"rating_avg": number,"rating_count": number,"roles": (Database["public"]['Enums']["app_role"])[],"total_count": number,"years_experience": number
            }[]
                           },
"send_booking_reminders":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"send_message":
{ Args: { "p_attachments"?: Json,"p_body"?: string,"p_conversation_id": string }; Returns: {
              "attachment_count": number,
"body": string,
"conversation_id": string,
"created_at": string,
"id": number,
"sender_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "messages"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_booking_payment_status":
{ Args: { "p_booking_id": string,"p_reason"?: string,"p_status": Database["public"]['Enums']["payment_status"] }; Returns: undefined
                           },
"set_job_application_status":
{ Args: { "p_application_id": string,"p_status": Database["public"]['Enums']["job_application_status"] }; Returns: undefined
                           },
"start_conversation":
{ Args: { "p_other_user_id": string }; Returns: string
                           },
"submit_identity_verification":
{ Args: { "p_address_line": string,"p_area_name": string,"p_city_id": number,"p_cnic_back_path": string,"p_cnic_front_path": string,"p_cnic_number": string,"p_consent": boolean,"p_consent_version": string,"p_full_legal_name": string,"p_landmark": string,"p_photo_path": string }; Returns: Database["public"]['Enums']["verification_status"]
                           },
"submit_police_evidence":
{ Args: { "p_authority": string,"p_district": string,"p_document_path": string,"p_expires_on": string,"p_reference_number": string,"p_verified_on": string }; Returns: Database["public"]['Enums']["police_verification_status"]
                           },
"submit_professional_credential":
{ Args: { "p_credential_id"?: string,"p_credential_type": Database["public"]['Enums']["credential_type"],"p_document_path"?: string,"p_experience_years"?: number,"p_expires_on"?: string,"p_institution"?: string,"p_issued_on"?: string,"p_issuing_body"?: string,"p_qualification_level"?: Database["public"]['Enums']["qualification_level"],"p_reference_name"?: string,"p_reference_phone"?: string,"p_reference_relationship"?: string,"p_registration_number"?: string,"p_specialties"?: (string)[],"p_supporting_document_paths"?: (string)[],"p_title": string }; Returns: string
                           },
"submit_review":
{ Args: { "p_booking_id": string,"p_comment"?: string,"p_rating": number }; Returns: string
                           },
"unblock_user":
{ Args: { "p_user_id": string }; Returns: undefined
                           },
"withdraw_job_application":
{ Args: { "p_application_id": string }; Returns: undefined
                           }
          }
          Enums: {
            "app_locale": "en"|"ur","app_role": "customer"|"house_helper"|"nurse"|"physiotherapist"|"admin","booking_status": "pending"|"confirmed"|"rejected"|"cancelled"|"completed"|"expired","credential_type": "experience_reference"|"nursing_degree"|"nursing_registration"|"physiotherapy_degree"|"physiotherapy_registration"|"other_certificate","engagement_type": "one_time"|"part_time"|"permanent"|"live_in","identity_rejection_reason": "document_unreadable"|"document_incomplete"|"details_mismatch"|"photo_mismatch"|"document_expired"|"not_a_cnic"|"other","job_application_status": "applied"|"shortlisted"|"offered"|"hired"|"declined"|"not_selected"|"withdrawn","job_post_status": "open"|"filled"|"closed","payment_status": "unpaid"|"paid"|"disputed","police_rejection_reason": "document_unreadable"|"details_mismatch"|"not_authentic"|"expired"|"authority_not_recognised"|"other","police_verification_status": "requested"|"pending"|"submitted"|"completed"|"rejected","pricing_unit": "hourly"|"daily"|"monthly"|"per_session"|"fixed"|"package","provider_gender": "female"|"male"|"other","qualification_level": "certificate"|"diploma"|"bachelors"|"post_rn_bachelors"|"masters"|"doctorate"|"other","report_reason": "safety"|"harassment"|"fraud"|"no_show"|"poor_service"|"inappropriate_content"|"fake_profile"|"payment"|"other"|"employment_terms","report_status": "open"|"in_review"|"resolved"|"dismissed","verification_status": "not_submitted"|"pending"|"verified"|"rejected"|"resubmission_required"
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
            "app_locale": ["en", "ur"],"app_role": ["customer", "house_helper", "nurse", "physiotherapist", "admin"],"booking_status": ["pending", "confirmed", "rejected", "cancelled", "completed", "expired"],"credential_type": ["experience_reference", "nursing_degree", "nursing_registration", "physiotherapy_degree", "physiotherapy_registration", "other_certificate"],"engagement_type": ["one_time", "part_time", "permanent", "live_in"],"identity_rejection_reason": ["document_unreadable", "document_incomplete", "details_mismatch", "photo_mismatch", "document_expired", "not_a_cnic", "other"],"job_application_status": ["applied", "shortlisted", "offered", "hired", "declined", "not_selected", "withdrawn"],"job_post_status": ["open", "filled", "closed"],"payment_status": ["unpaid", "paid", "disputed"],"police_rejection_reason": ["document_unreadable", "details_mismatch", "not_authentic", "expired", "authority_not_recognised", "other"],"police_verification_status": ["requested", "pending", "submitted", "completed", "rejected"],"pricing_unit": ["hourly", "daily", "monthly", "per_session", "fixed", "package"],"provider_gender": ["female", "male", "other"],"qualification_level": ["certificate", "diploma", "bachelors", "post_rn_bachelors", "masters", "doctorate", "other"],"report_reason": ["safety", "harassment", "fraud", "no_show", "poor_service", "inappropriate_content", "fake_profile", "payment", "other", "employment_terms"],"report_status": ["open", "in_review", "resolved", "dismissed"],"verification_status": ["not_submitted", "pending", "verified", "rejected", "resubmission_required"]
          }
        }
} as const
