export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      api_tokens: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          kind: string
          label: string
          last_used_at: string | null
          oauth_client_id: string | null
          refresh_expires_at: string | null
          refresh_hash: string | null
          revoked_at: string | null
          scopes: string[]
          token_hash: string
          trip_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          kind?: string
          label: string
          last_used_at?: string | null
          oauth_client_id?: string | null
          refresh_expires_at?: string | null
          refresh_hash?: string | null
          revoked_at?: string | null
          scopes?: string[]
          token_hash: string
          trip_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          kind?: string
          label?: string
          last_used_at?: string | null
          oauth_client_id?: string | null
          refresh_expires_at?: string | null
          refresh_hash?: string | null
          revoked_at?: string | null
          scopes?: string[]
          token_hash?: string
          trip_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "api_tokens_oauth_client_fk"
            columns: ["oauth_client_id"]
            isOneToOne: false
            referencedRelation: "oauth_clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "api_tokens_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      checklist_items: {
        Row: {
          category: string
          created_at: string
          display_order: number
          done_at: string | null
          due_date: string | null
          id: string
          is_done: boolean
          notes: string | null
          priority: string
          title: string
          trip_id: string
          _checklist_sig: string | null
        }
        ComputedFields: "_checklist_sig"
        Insert: {
          category?: string
          created_at?: string
          display_order?: number
          done_at?: string | null
          due_date?: string | null
          id?: string
          is_done?: boolean
          notes?: string | null
          priority?: string
          title: string
          trip_id: string
        }
        Update: {
          category?: string
          created_at?: string
          display_order?: number
          done_at?: string | null
          due_date?: string | null
          id?: string
          is_done?: boolean
          notes?: string | null
          priority?: string
          title?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checklist_items_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      checklist_proposals: {
        Row: {
          base: NonNullable<Json>
          created_at: string
          created_by: string
          decided_at: string | null
          expires_at: string
          id: string
          note: string | null
          op_count: number
          ops: NonNullable<Json>
          payload_hash: string | null
          request_id: string | null
          result: Json | null
          status: string
          token_id: string | null
          trip_id: string
          _checklist_analyze: Json | null
        }
        ComputedFields: "_checklist_analyze"
        Insert: {
          base?: NonNullable<Json>
          created_at?: string
          created_by: string
          decided_at?: string | null
          expires_at?: string
          id?: string
          note?: string | null
          op_count: number
          ops: NonNullable<Json>
          payload_hash?: string | null
          request_id?: string | null
          result?: Json | null
          status?: string
          token_id?: string | null
          trip_id: string
        }
        Update: {
          base?: NonNullable<Json>
          created_at?: string
          created_by?: string
          decided_at?: string | null
          expires_at?: string
          id?: string
          note?: string | null
          op_count?: number
          ops?: NonNullable<Json>
          payload_hash?: string | null
          request_id?: string | null
          result?: Json | null
          status?: string
          token_id?: string | null
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checklist_proposals_token_id_fkey"
            columns: ["token_id"]
            isOneToOne: false
            referencedRelation: "api_tokens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_proposals_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      day_entries: {
        Row: {
          created_at: string
          day_id: string
          description: string | null
          display_order: number
          entry_type: Database["public"]["Enums"]["entry_type"]
          google_maps_url: string | null
          icon_emoji: string | null
          id: string
          latitude: number | null
          linked_hotel_id: string | null
          linked_recommendation_id: string | null
          location_name: string | null
          longitude: number | null
          photo_url: string | null
          time_of_day: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          day_id: string
          description?: string | null
          display_order?: number
          entry_type: Database["public"]["Enums"]["entry_type"]
          google_maps_url?: string | null
          icon_emoji?: string | null
          id?: string
          latitude?: number | null
          linked_hotel_id?: string | null
          linked_recommendation_id?: string | null
          location_name?: string | null
          longitude?: number | null
          photo_url?: string | null
          time_of_day?: string | null
          title: string
        }
        Update: {
          created_at?: string
          day_id?: string
          description?: string | null
          display_order?: number
          entry_type?: Database["public"]["Enums"]["entry_type"]
          google_maps_url?: string | null
          icon_emoji?: string | null
          id?: string
          latitude?: number | null
          linked_hotel_id?: string | null
          linked_recommendation_id?: string | null
          location_name?: string | null
          longitude?: number | null
          photo_url?: string | null
          time_of_day?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "day_entries_day_id_fkey"
            columns: ["day_id"]
            isOneToOne: false
            referencedRelation: "itinerary_days"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "day_entries_linked_hotel_id_fkey"
            columns: ["linked_hotel_id"]
            isOneToOne: false
            referencedRelation: "hotels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "day_entries_linked_recommendation_id_fkey"
            columns: ["linked_recommendation_id"]
            isOneToOne: false
            referencedRelation: "recommendations"
            referencedColumns: ["id"]
          },
        ]
      }
      day_replace_proposals: {
        Row: {
          created_at: string
          created_by: string
          day_id: string
          decided_at: string | null
          entries: NonNullable<Json>
          entry_count: number
          expires_at: string
          fingerprint: string
          id: string
          location_source_names: string[] | null
          location_sources: string[]
          note: string | null
          request_id: string
          status: string
          superseded_request_ids: string[]
          token_id: string | null
          trip_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          day_id: string
          decided_at?: string | null
          entries: NonNullable<Json>
          entry_count: number
          expires_at?: string
          fingerprint: string
          id?: string
          location_source_names?: string[] | null
          location_sources?: string[]
          note?: string | null
          request_id?: string
          status?: string
          superseded_request_ids?: string[]
          token_id?: string | null
          trip_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          day_id?: string
          decided_at?: string | null
          entries?: NonNullable<Json>
          entry_count?: number
          expires_at?: string
          fingerprint?: string
          id?: string
          location_source_names?: string[] | null
          location_sources?: string[]
          note?: string | null
          request_id?: string
          status?: string
          superseded_request_ids?: string[]
          token_id?: string | null
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "day_replace_proposals_day_id_fkey"
            columns: ["day_id"]
            isOneToOne: false
            referencedRelation: "itinerary_days"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "day_replace_proposals_token_id_fkey"
            columns: ["token_id"]
            isOneToOne: false
            referencedRelation: "api_tokens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "day_replace_proposals_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      day_replace_runs: {
        Row: {
          created_at: string
          day_id: string
          id: string
          payload_hash: string
          request_id: string
          result: Json | null
          status: string
          trip_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          day_id: string
          id?: string
          payload_hash: string
          request_id: string
          result?: Json | null
          status?: string
          trip_id: string
        }
        Update: {
          created_at?: string
          day_id?: string
          id?: string
          payload_hash?: string
          request_id?: string
          result?: Json | null
          status?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "day_replace_runs_day_id_fkey"
            columns: ["day_id"]
            isOneToOne: false
            referencedRelation: "itinerary_days"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "day_replace_runs_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      day_snapshots: {
        Row: {
          created_at: string
          day_id: string
          entries: NonNullable<Json>
          entry_count: number
          id: string
          name: string
          reason: string
          trip_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          day_id: string
          entries?: NonNullable<Json>
          entry_count?: number
          id?: string
          name: string
          reason?: string
          trip_id: string
        }
        Update: {
          created_at?: string
          day_id?: string
          entries?: NonNullable<Json>
          entry_count?: number
          id?: string
          name?: string
          reason?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "day_snapshots_day_id_fkey"
            columns: ["day_id"]
            isOneToOne: false
            referencedRelation: "itinerary_days"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "day_snapshots_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      document_files: {
        Row: {
          created_at: string
          document_id: string | null
          id: string
          mime: string
          path: string
          proposal_id: string | null
          size: number
          status: string
          trip_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          document_id?: string | null
          id?: string
          mime: string
          path: string
          proposal_id?: string | null
          size: number
          status: string
          trip_id: string
        }
        Update: {
          created_at?: string
          document_id?: string | null
          id?: string
          mime?: string
          path?: string
          proposal_id?: string | null
          size?: number
          status?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_files_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_files_proposal_id_fkey"
            columns: ["proposal_id"]
            isOneToOne: false
            referencedRelation: "document_proposals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_files_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      document_proposals: {
        Row: {
          base: string | null
          created_at: string
          created_by: string
          decided_at: string | null
          expires_at: string
          fields: NonNullable<Json>
          id: string
          note: string | null
          payload_hash: string
          request_id: string
          result: Json | null
          status: string
          target_document_id: string | null
          token_id: string | null
          trip_id: string
          upload_id: string | null
          wants_file: boolean
          _doc_view_hash: string | null
        }
        ComputedFields: "_doc_view_hash"
        Insert: {
          base?: string | null
          created_at?: string
          created_by: string
          decided_at?: string | null
          expires_at?: string
          fields: NonNullable<Json>
          id?: string
          note?: string | null
          payload_hash: string
          request_id: string
          result?: Json | null
          status?: string
          target_document_id?: string | null
          token_id?: string | null
          trip_id: string
          upload_id?: string | null
          wants_file?: boolean
        }
        Update: {
          base?: string | null
          created_at?: string
          created_by?: string
          decided_at?: string | null
          expires_at?: string
          fields?: NonNullable<Json>
          id?: string
          note?: string | null
          payload_hash?: string
          request_id?: string
          result?: Json | null
          status?: string
          target_document_id?: string | null
          token_id?: string | null
          trip_id?: string
          upload_id?: string | null
          wants_file?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "document_proposals_target_document_id_fkey"
            columns: ["target_document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_proposals_token_id_fkey"
            columns: ["token_id"]
            isOneToOne: false
            referencedRelation: "api_tokens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_proposals_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      document_uploads: {
        Row: {
          cleaned_at: string | null
          created_at: string
          declared_mime: string
          declared_size: number
          expires_at: string
          file_name: string | null
          final_path: string | null
          id: string
          mime: string | null
          proposal_id: string
          sha256: string | null
          size: number | null
          staged_path: string
          status: string
          trip_id: string
          uploaded_by: string
        }
        ComputedFields: never
        Insert: {
          cleaned_at?: string | null
          created_at?: string
          declared_mime: string
          declared_size: number
          expires_at: string
          file_name?: string | null
          final_path?: string | null
          id?: string
          mime?: string | null
          proposal_id: string
          sha256?: string | null
          size?: number | null
          staged_path: string
          status?: string
          trip_id: string
          uploaded_by: string
        }
        Update: {
          cleaned_at?: string | null
          created_at?: string
          declared_mime?: string
          declared_size?: number
          expires_at?: string
          file_name?: string | null
          final_path?: string | null
          id?: string
          mime?: string | null
          proposal_id?: string
          sha256?: string | null
          size?: number | null
          staged_path?: string
          status?: string
          trip_id?: string
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_uploads_proposal_id_fkey"
            columns: ["proposal_id"]
            isOneToOne: false
            referencedRelation: "document_proposals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_uploads_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      documents: {
        Row: {
          amount_ils: number | null
          barcode_type: string | null
          barcode_value: string | null
          created_at: string
          display_order: number
          external_url: string | null
          file_mime: string | null
          file_path: string | null
          file_size: number | null
          file_url: string | null
          id: string
          is_paid: boolean
          linked_recommendation_id: string | null
          notes: string | null
          title: string
          trip_id: string
          type: string
          valid_date: string | null
        }
        ComputedFields: never
        Insert: {
          amount_ils?: number | null
          barcode_type?: string | null
          barcode_value?: string | null
          created_at?: string
          display_order?: number
          external_url?: string | null
          file_mime?: string | null
          file_path?: string | null
          file_size?: number | null
          file_url?: string | null
          id?: string
          is_paid?: boolean
          linked_recommendation_id?: string | null
          notes?: string | null
          title: string
          trip_id: string
          type: string
          valid_date?: string | null
        }
        Update: {
          amount_ils?: number | null
          barcode_type?: string | null
          barcode_value?: string | null
          created_at?: string
          display_order?: number
          external_url?: string | null
          file_mime?: string | null
          file_path?: string | null
          file_size?: number | null
          file_url?: string | null
          id?: string
          is_paid?: boolean
          linked_recommendation_id?: string | null
          notes?: string | null
          title?: string
          trip_id?: string
          type?: string
          valid_date?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "documents_linked_recommendation_id_fkey"
            columns: ["linked_recommendation_id"]
            isOneToOne: false
            referencedRelation: "recommendations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      expenses: {
        Row: {
          amount_foreign: number | null
          amount_ils: number
          category: Database["public"]["Enums"]["expense_category"]
          created_at: string
          description: string | null
          expense_date: string
          foreign_currency: string | null
          id: string
          linked_hotel_id: string | null
          linked_recommendation_id: string | null
          location_name: string | null
          trip_id: string
          _expense_sig: string | null
        }
        ComputedFields: "_expense_sig"
        Insert: {
          amount_foreign?: number | null
          amount_ils: number
          category: Database["public"]["Enums"]["expense_category"]
          created_at?: string
          description?: string | null
          expense_date?: string
          foreign_currency?: string | null
          id?: string
          linked_hotel_id?: string | null
          linked_recommendation_id?: string | null
          location_name?: string | null
          trip_id: string
        }
        Update: {
          amount_foreign?: number | null
          amount_ils?: number
          category?: Database["public"]["Enums"]["expense_category"]
          created_at?: string
          description?: string | null
          expense_date?: string
          foreign_currency?: string | null
          id?: string
          linked_hotel_id?: string | null
          linked_recommendation_id?: string | null
          location_name?: string | null
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "expenses_linked_hotel_id_fkey"
            columns: ["linked_hotel_id"]
            isOneToOne: false
            referencedRelation: "hotels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_linked_recommendation_id_fkey"
            columns: ["linked_recommendation_id"]
            isOneToOne: false
            referencedRelation: "recommendations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      google_api_usage: {
        Row: {
          day: string
          kind: string
          scope: string
          units: number
        }
        ComputedFields: never
        Insert: {
          day: string
          kind: string
          scope: string
          units: number
        }
        Update: {
          day?: string
          kind?: string
          scope?: string
          units?: number
        }
        Relationships: []
      }
      hotels: {
        Row: {
          address: string | null
          booking_platform: string | null
          cancellation_deadline: string | null
          checkin_date: string | null
          checkout_date: string | null
          city: string | null
          confirmation_url: string | null
          created_at: string
          google_maps_url: string | null
          hotel_name: string
          id: string
          latitude: number | null
          longitude: number | null
          notes: string | null
          photo_url: string | null
          post_stay_rating: number | null
          post_stay_review: string | null
          price_per_night_ils: number | null
          total_cost_ils: number | null
          trip_id: string
          type: Database["public"]["Enums"]["hotel_type"]
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          booking_platform?: string | null
          cancellation_deadline?: string | null
          checkin_date?: string | null
          checkout_date?: string | null
          city?: string | null
          confirmation_url?: string | null
          created_at?: string
          google_maps_url?: string | null
          hotel_name: string
          id?: string
          latitude?: number | null
          longitude?: number | null
          notes?: string | null
          photo_url?: string | null
          post_stay_rating?: number | null
          post_stay_review?: string | null
          price_per_night_ils?: number | null
          total_cost_ils?: number | null
          trip_id: string
          type?: Database["public"]["Enums"]["hotel_type"]
        }
        Update: {
          address?: string | null
          booking_platform?: string | null
          cancellation_deadline?: string | null
          checkin_date?: string | null
          checkout_date?: string | null
          city?: string | null
          confirmation_url?: string | null
          created_at?: string
          google_maps_url?: string | null
          hotel_name?: string
          id?: string
          latitude?: number | null
          longitude?: number | null
          notes?: string | null
          photo_url?: string | null
          post_stay_rating?: number | null
          post_stay_review?: string | null
          price_per_night_ils?: number | null
          total_cost_ils?: number | null
          trip_id?: string
          type?: Database["public"]["Enums"]["hotel_type"]
        }
        Relationships: [
          {
            foreignKeyName: "hotels_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      import_sources: {
        Row: {
          created_at: string
          id: string
          kind: string
          name: string
          source_url: string | null
          trip_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind?: string
          name: string
          source_url?: string | null
          trip_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          name?: string
          source_url?: string | null
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "import_sources_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      item_proposals: {
        Row: {
          base: NonNullable<Json>
          created_at: string
          created_by: string
          decided_at: string | null
          expires_at: string
          id: string
          kind: string
          note: string | null
          op_count: number
          ops: NonNullable<Json>
          payload_hash: string
          request_id: string
          result: Json | null
          status: string
          token_id: string | null
          trip_id: string
          _item_analyze: Json | null
        }
        ComputedFields: "_item_analyze"
        Insert: {
          base: NonNullable<Json>
          created_at?: string
          created_by: string
          decided_at?: string | null
          expires_at?: string
          id?: string
          kind: string
          note?: string | null
          op_count: number
          ops: NonNullable<Json>
          payload_hash: string
          request_id: string
          result?: Json | null
          status?: string
          token_id?: string | null
          trip_id: string
        }
        Update: {
          base?: NonNullable<Json>
          created_at?: string
          created_by?: string
          decided_at?: string | null
          expires_at?: string
          id?: string
          kind?: string
          note?: string | null
          op_count?: number
          ops?: NonNullable<Json>
          payload_hash?: string
          request_id?: string
          result?: Json | null
          status?: string
          token_id?: string | null
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "item_proposals_token_id_fkey"
            columns: ["token_id"]
            isOneToOne: false
            referencedRelation: "api_tokens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_proposals_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      itinerary_days: {
        Row: {
          city_label: string | null
          created_at: string
          date: string
          day_number: number
          id: string
          notes: string | null
          trip_id: string
          version_id: string | null
        }
        ComputedFields: never
        Insert: {
          city_label?: string | null
          created_at?: string
          date: string
          day_number: number
          id?: string
          notes?: string | null
          trip_id: string
          version_id?: string | null
        }
        Update: {
          city_label?: string | null
          created_at?: string
          date?: string
          day_number?: number
          id?: string
          notes?: string | null
          trip_id?: string
          version_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "itinerary_days_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "itinerary_days_version_id_fkey"
            columns: ["version_id"]
            isOneToOne: false
            referencedRelation: "itinerary_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      itinerary_versions: {
        Row: {
          ai_tool: string | null
          created_at: string
          id: string
          is_active: boolean
          name: string
          source: string
          trip_id: string
        }
        ComputedFields: never
        Insert: {
          ai_tool?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          source?: string
          trip_id: string
        }
        Update: {
          ai_tool?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          source?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "itinerary_versions_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      oauth_clients: {
        Row: {
          client_name: string
          created_at: string
          id: string
          kind: string
          last_used_at: string | null
          redirect_uris: string[]
          secret_hash: string | null
        }
        ComputedFields: never
        Insert: {
          client_name: string
          created_at?: string
          id: string
          kind?: string
          last_used_at?: string | null
          redirect_uris: string[]
          secret_hash?: string | null
        }
        Update: {
          client_name?: string
          created_at?: string
          id?: string
          kind?: string
          last_used_at?: string | null
          redirect_uris?: string[]
          secret_hash?: string | null
        }
        Relationships: []
      }
      oauth_codes: {
        Row: {
          client_id: string
          code_challenge: string
          code_hash: string
          created_at: string
          expires_at: string
          redirect_uri: string
          resource: string | null
          scopes: string[]
          token_id: string | null
          trip_id: string
          used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          client_id: string
          code_challenge: string
          code_hash: string
          created_at?: string
          expires_at: string
          redirect_uri: string
          resource?: string | null
          scopes: string[]
          token_id?: string | null
          trip_id: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          client_id?: string
          code_challenge?: string
          code_hash?: string
          created_at?: string
          expires_at?: string
          redirect_uri?: string
          resource?: string | null
          scopes?: string[]
          token_id?: string | null
          trip_id?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "oauth_codes_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "oauth_clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oauth_codes_token_id_fkey"
            columns: ["token_id"]
            isOneToOne: false
            referencedRelation: "api_tokens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oauth_codes_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      oauth_retired_refresh: {
        Row: {
          refresh_hash: string
          retired_at: string
          token_id: string
        }
        ComputedFields: never
        Insert: {
          refresh_hash: string
          retired_at?: string
          token_id: string
        }
        Update: {
          refresh_hash?: string
          retired_at?: string
          token_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "oauth_retired_refresh_token_id_fkey"
            columns: ["token_id"]
            isOneToOne: false
            referencedRelation: "api_tokens"
            referencedColumns: ["id"]
          },
        ]
      }
      recommendation_sources: {
        Row: {
          created_at: string
          recommendation_id: string
          source_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          recommendation_id: string
          source_id: string
        }
        Update: {
          created_at?: string
          recommendation_id?: string
          source_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recommendation_sources_recommendation_id_fkey"
            columns: ["recommendation_id"]
            isOneToOne: false
            referencedRelation: "recommendations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recommendation_sources_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "import_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      recommendations: {
        Row: {
          address: string | null
          booking_deadline: string | null
          booking_note: string | null
          booking_status: string | null
          booking_time: string | null
          booking_url: string | null
          city: string | null
          created_at: string
          google_maps_url: string | null
          google_rating: number | null
          google_rating_count: number | null
          id: string
          latitude: number | null
          longitude: number | null
          name: string
          name_norm: string | null
          notes: string | null
          photo_url: string | null
          provider: string | null
          provider_place_id: string | null
          rating: number | null
          review: string | null
          status: Database["public"]["Enums"]["rec_status"]
          trip_id: string
          type: Database["public"]["Enums"]["rec_type"]
          visited_at: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          booking_deadline?: string | null
          booking_note?: string | null
          booking_status?: string | null
          booking_time?: string | null
          booking_url?: string | null
          city?: string | null
          created_at?: string
          google_maps_url?: string | null
          google_rating?: number | null
          google_rating_count?: number | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          name: string
          name_norm?: never
          notes?: string | null
          photo_url?: string | null
          provider?: string | null
          provider_place_id?: string | null
          rating?: number | null
          review?: string | null
          status?: Database["public"]["Enums"]["rec_status"]
          trip_id: string
          type: Database["public"]["Enums"]["rec_type"]
          visited_at?: string | null
        }
        Update: {
          address?: string | null
          booking_deadline?: string | null
          booking_note?: string | null
          booking_status?: string | null
          booking_time?: string | null
          booking_url?: string | null
          city?: string | null
          created_at?: string
          google_maps_url?: string | null
          google_rating?: number | null
          google_rating_count?: number | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          name?: string
          name_norm?: never
          notes?: string | null
          photo_url?: string | null
          provider?: string | null
          provider_place_id?: string | null
          rating?: number | null
          review?: string | null
          status?: Database["public"]["Enums"]["rec_status"]
          trip_id?: string
          type?: Database["public"]["Enums"]["rec_type"]
          visited_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "recommendations_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      settings: {
        Row: {
          base_currency: string
          foreign_currency: string
          id: string
          manual_exchange_rate: number | null
          trip_id: string
        }
        ComputedFields: never
        Insert: {
          base_currency?: string
          foreign_currency?: string
          id?: string
          manual_exchange_rate?: number | null
          trip_id: string
        }
        Update: {
          base_currency?: string
          foreign_currency?: string
          id?: string
          manual_exchange_rate?: number | null
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "settings_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: true
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      trips: {
        Row: {
          cover_photo_path: string | null
          created_at: string
          currency_code: string
          destination_country: string | null
          end_date: string
          entry_pin: string
          food_budget: string
          id: string
          num_travelers: number
          owner_id: string
          share_token: string | null
          shared_user_ids: string[]
          start_date: string
          title: string
          total_budget_ils: number
          travel_interests: string[]
          travel_notes: string | null
          travel_pace: string
        }
        ComputedFields: never
        Insert: {
          cover_photo_path?: string | null
          created_at?: string
          currency_code?: string
          destination_country?: string | null
          end_date: string
          entry_pin: string
          food_budget?: string
          id?: string
          num_travelers?: number
          owner_id: string
          share_token?: string | null
          shared_user_ids?: string[]
          start_date: string
          title: string
          total_budget_ils?: number
          travel_interests?: string[]
          travel_notes?: string | null
          travel_pace?: string
        }
        Update: {
          cover_photo_path?: string | null
          created_at?: string
          currency_code?: string
          destination_country?: string | null
          end_date?: string
          entry_pin?: string
          food_budget?: string
          id?: string
          num_travelers?: number
          owner_id?: string
          share_token?: string | null
          shared_user_ids?: string[]
          start_date?: string
          title?: string
          total_budget_ils?: number
          travel_interests?: string[]
          travel_notes?: string | null
          travel_pace?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      _checklist_analyze: {
        Args: {
          _p: Omit<
            Database["public"]["Tables"]["checklist_proposals"]["Row"],
            Database["public"]["Tables"]["checklist_proposals"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _checklist_norm: { Args: { _t: string }; Returns: string }
      _checklist_op_error: { Args: { _o: Json }; Returns: string }
      _checklist_sig: {
        Args: {
          _i: Omit<
            Database["public"]["Tables"]["checklist_items"]["Row"],
            Database["public"]["Tables"]["checklist_items"]["ComputedFields"]
          >
        }
        Returns: string
      }
      _checklist_token_live: {
        Args: { _token_id: string; _trip_id: string }
        Returns: boolean
      }
      _checklist_token_ok: { Args: { _token_id: string }; Returns: boolean }
      _checklist_view_hash: {
        Args: {
          _a: Json
          _p: Omit<
            Database["public"]["Tables"]["checklist_proposals"]["Row"],
            Database["public"]["Tables"]["checklist_proposals"]["ComputedFields"]
          >
        }
        Returns: string
      }
      _day_replace_fingerprint: { Args: { _day_id: string }; Returns: string }
      _day_replace_rows: {
        Args: { _day_id: string }
        Returns: {
          booking_status: string
          created_at: string
          display_order: number
          entry_type: string
          id: string
          is_protected: boolean
          linked_hotel_id: string
          linked_recommendation_id: string
          protect_reason: string
          row_sig: string
          time_of_day: string
          title: string
        }[]
      }
      _doc_apply_check: {
        Args: {
          _p: Omit<
            Database["public"]["Tables"]["document_proposals"]["Row"],
            Database["public"]["Tables"]["document_proposals"]["ComputedFields"]
          >
          _seen_hash: string
        }
        Returns: string
      }
      _doc_fields_error: {
        Args: { _f: Json; _is_add: boolean }
        Returns: string
      }
      _doc_fp: { Args: { _doc_id: string }; Returns: string }
      _doc_token_live: {
        Args: { _token_id: string; _trip_id: string }
        Returns: boolean
      }
      _doc_view_hash: {
        Args: {
          _p: Omit<
            Database["public"]["Tables"]["document_proposals"]["Row"],
            Database["public"]["Tables"]["document_proposals"]["ComputedFields"]
          >
        }
        Returns: string
      }
      _expense_sig: {
        Args: {
          _e: Omit<
            Database["public"]["Tables"]["expenses"]["Row"],
            Database["public"]["Tables"]["expenses"]["ComputedFields"]
          >
        }
        Returns: string
      }
      _is_google_maps_url: { Args: { _u: string }; Returns: boolean }
      _item_analyze: {
        Args: {
          _p: Omit<
            Database["public"]["Tables"]["item_proposals"]["Row"],
            Database["public"]["Tables"]["item_proposals"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _item_money_ctx: { Args: { _trip_id: string }; Returns: Json }
      _item_text_ok: {
        Args: { _k: string; _max: number; _o: Json }
        Returns: boolean
      }
      _item_token_live: {
        Args: { _scope: string; _token_id: string; _trip_id: string }
        Returns: boolean
      }
      _item_view_hash: {
        Args: {
          _a: Json
          _p: Omit<
            Database["public"]["Tables"]["item_proposals"]["Row"],
            Database["public"]["Tables"]["item_proposals"]["ComputedFields"]
          >
        }
        Returns: string
      }
      _oauth_pkce_s256: { Args: { _verifier: string }; Returns: string }
      _oauth_redirect_uris_ok: { Args: { _uris: string[] }; Returns: boolean }
      _oauth_scopes_ok: { Args: { _scopes: string[] }; Returns: boolean }
      _proposal_claim: {
        Args: { _id: string; _seen_fingerprint: string }
        Returns: Json
      }
      _proposal_done: {
        Args: { _day_id: string; _request_id: string; _superseded: string[] }
        Returns: Json
      }
      _proposal_token_ok: { Args: { _token_id: string }; Returns: boolean }
      api_create_checklist_proposal:
        | {
            Args: { _hash: string; _note: string; _ops: Json; _trip_id: string }
            Returns: Json
          }
        | {
            Args: {
              _hash: string
              _note: string
              _ops: Json
              _request_id: string
              _trip_id: string
            }
            Returns: Json
          }
      api_create_day_proposal: {
        Args: {
          _date: string
          _entries: Json
          _hash: string
          _note: string
          _trip_id: string
        }
        Returns: Json
      }
      api_create_document_proposal: {
        Args: {
          _fields: Json
          _hash: string
          _note: string
          _request_id: string
          _target: string
          _trip_id: string
          _wants_file: boolean
        }
        Returns: Json
      }
      api_create_expense_proposal: {
        Args: {
          _hash: string
          _live_fx?: Json
          _note: string
          _ops: Json
          _request_id: string
          _trip_id: string
        }
        Returns: Json
      }
      api_create_itinerary_proposal: {
        Args: {
          _hash: string
          _note: string
          _ops: Json
          _request_id: string
          _trip_id: string
        }
        Returns: Json
      }
      api_itinerary_items: {
        Args: {
          _after_created: string
          _after_date: string
          _after_id: string
          _after_order: number
          _date: string
          _limit: number
          _trip_id: string
          _version_id: string
        }
        Returns: {
          created_at: string
          day_date: string
          day_number: number
          description: string
          display_order: number
          entry_type: string
          google_maps_url: string
          id: string
          latitude: number
          linked_hotel_id: string
          linked_recommendation_id: string
          location_name: string
          longitude: number
          time_of_day: string
          title: string
        }[]
      }
      api_resolve_token: {
        Args: { _hash: string; _trip_id: string }
        Returns: {
          resolved_trip_id: string
          status: string
          token_user_id: string
        }[]
      }
      apply_checklist_proposal: {
        Args: { _accept_duplicates: number[]; _id: string; _seen_hash: string }
        Returns: Json
      }
      apply_day_proposal: {
        Args: { _id: string; _seen_fingerprint: string }
        Returns: Json
      }
      apply_item_proposal: {
        Args: { _accept_duplicates: number[]; _id: string; _seen_hash: string }
        Returns: Json
      }
      booking_notes_block: {
        Args: { _note: string; _time: string; _url: string }
        Returns: string
      }
      can_access_trip: { Args: { _trip_id: string }; Returns: boolean }
      claim_document_apply: {
        Args: { _id: string; _seen_hash: string }
        Returns: Json
      }
      claim_share: { Args: { _token: string }; Returns: string }
      consume_google_quota: {
        Args: {
          _global_limit: number
          _kind: string
          _units: number
          _user: string
          _user_limit: number
        }
        Returns: string
      }
      detach_document_file: { Args: { _document_id: string }; Returns: Json }
      document_proposal_staged_path: {
        Args: { _proposal_id: string }
        Returns: string
      }
      finalize_document_proposal: {
        Args: { _id: string; _seen_hash: string }
        Returns: Json
      }
      get_checklist_proposal_view: { Args: { _id: string }; Returns: Json }
      get_day_proposal_view: { Args: { _id: string }; Returns: Json }
      get_document_proposal_view: { Args: { _id: string }; Returns: Json }
      get_item_proposal_view: { Args: { _id: string }; Returns: Json }
      get_trip_members: {
        Args: { _trip_id: string }
        Returns: {
          display_name: string
          is_owner: boolean
          join_order: number
          user_id: string
        }[]
      }
      import_my_map: {
        Args: {
          _city: string
          _name: string
          _places: Json
          _trip_id: string
          _url: string
        }
        Returns: {
          is_new: boolean
          place_index: number
          recommendation_id: string
        }[]
      }
      leave_trip: { Args: { _trip_id: string }; Returns: undefined }
      mark_recommendation_booked: {
        Args: {
          _booking_note: string
          _booking_time: string
          _booking_url: string
          _rec_id: string
        }
        Returns: string
      }
      oauth_exchange_code: {
        Args: {
          _access_hash: string
          _client_id: string
          _client_secret_hash: string
          _code_hash: string
          _code_verifier: string
          _redirect_uri: string
          _refresh_hash: string
          _resource: string
        }
        Returns: Json
      }
      oauth_rotate_refresh: {
        Args: {
          _client_id: string
          _client_secret_hash: string
          _new_access_hash: string
          _new_refresh_hash: string
          _refresh_hash: string
        }
        Returns: Json
      }
      prepare_day_replace: { Args: { _day_id: string }; Returns: Json }
      reconfirm_day_proposal: {
        Args: { _id: string; _seen_fingerprint: string }
        Returns: Json
      }
      reject_checklist_proposal: { Args: { _id: string }; Returns: Json }
      reject_day_proposal: { Args: { _id: string }; Returns: Json }
      reject_document_proposal: { Args: { _id: string }; Returns: Json }
      reject_item_proposal: { Args: { _id: string }; Returns: Json }
      remove_trip_member: {
        Args: { _trip_id: string; _user_id: string }
        Returns: undefined
      }
      replace_day_entries: {
        Args: {
          _day_id: string
          _entries: Json
          _expected_fingerprint: string
          _request_id: string
          _snapshot_name: string
        }
        Returns: Json
      }
      reserve_document_upload: {
        Args: { _mime: string; _proposal_id: string; _size: number }
        Returns: Json
      }
      restore_day_snapshot: {
        Args: { _pre_restore_name: string; _snapshot_id: string }
        Returns: number
      }
      revise_day_proposal_locations: {
        Args: { _id: string; _locations: Json; _seen_fingerprint: string }
        Returns: Json
      }
      server_document_cleanup_candidates: {
        Args: { _limit: number }
        Returns: {
          paths: string[]
          upload_id: string
        }[]
      }
      server_document_cleanup_done: {
        Args: { _ids: string[] }
        Returns: number
      }
      server_mark_upload_copied: { Args: { _upload_id: string }; Returns: Json }
      server_mark_upload_staged: {
        Args: {
          _mime: string
          _name: string
          _sha: string
          _size: number
          _upload_id: string
          _user: string
        }
        Returns: Json
      }
      server_upload_for_user: {
        Args: { _upload_id: string; _user: string }
        Returns: Json
      }
      server_upload_paths: { Args: { _upload_id: string }; Returns: Json }
    }
    Enums: {
      entry_type:
        | "flight"
        | "hotel_checkin"
        | "attraction"
        | "food"
        | "transport"
        | "note"
      expense_category:
        | "food"
        | "attraction"
        | "transport"
        | "shopping"
        | "accommodation"
        | "other"
      hotel_type: "hotel" | "ryokan" | "other"
      rec_status: "wishlist" | "visited" | "skipped"
      rec_type: "food" | "attraction" | "hotel"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      entry_type: [
        "flight",
        "hotel_checkin",
        "attraction",
        "food",
        "transport",
        "note",
      ],
      expense_category: [
        "food",
        "attraction",
        "transport",
        "shopping",
        "accommodation",
        "other",
      ],
      hotel_type: ["hotel", "ryokan", "other"],
      rec_status: ["wishlist", "visited", "skipped"],
      rec_type: ["food", "attraction", "hotel"],
    },
  },
} as const
