export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

// Generated from the live Supabase schema (PostgREST OpenAPI). Regenerate after schema changes.
export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "12"
  }
  public: {
    Tables: {
      agent_transfers: {
        Row: {
          id: number
          agent_code: string
          transferred_to: string
          transfer_date: string
          effective_date: string
          reason: string
          transfer_type: string
          notes: string | null
          approved_by: string | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id: number
          agent_code: string
          transferred_to: string
          transfer_date: string
          effective_date: string
          reason: string
          transfer_type: string
          notes?: string | null
          approved_by?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: number
          agent_code?: string
          transferred_to?: string
          transfer_date?: string
          effective_date?: string
          reason?: string
          transfer_type?: string
          notes?: string | null
          approved_by?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      alerts: {
        Row: {
          id: string
          user_id: string | null
          title: string
          message: string
          type: string | null
          is_read: boolean | null
          created_at: string | null
        }
        Insert: {
          id?: string
          user_id?: string | null
          title: string
          message: string
          type?: string | null
          is_read?: boolean | null
          created_at?: string | null
        }
        Update: {
          id?: string
          user_id?: string | null
          title?: string
          message?: string
          type?: string | null
          is_read?: boolean | null
          created_at?: string | null
        }
        Relationships: []
      }
      cases: {
        Row: {
          id: string
          client_name: string
          policy_number: string
          premium: number | null
          product_type: string | null
          status: string | null
          submission_date: string | null
          agent_id: string | null
          introducer_name: string | null
          leader_name: string | null
          enforce_date: string | null
          created_at: string | null
          updated_at: string | null
          submission_date_timestamp: string | null
          credited_agent_id: string | null
          transfer_history: Json | null
          original_agent_id: string | null
          payment_frequency: string | null
          entry_month: string | null
        }
        Insert: {
          id?: string
          client_name: string
          policy_number: string
          premium?: number | null
          product_type?: string | null
          status?: string | null
          submission_date?: string | null
          agent_id?: string | null
          introducer_name?: string | null
          leader_name?: string | null
          enforce_date?: string | null
          created_at?: string | null
          updated_at?: string | null
          submission_date_timestamp?: string | null
          credited_agent_id?: string | null
          transfer_history?: Json | null
          original_agent_id?: string | null
          payment_frequency?: string | null
          entry_month?: string | null
        }
        Update: {
          id?: string
          client_name?: string
          policy_number?: string
          premium?: number | null
          product_type?: string | null
          status?: string | null
          submission_date?: string | null
          agent_id?: string | null
          introducer_name?: string | null
          leader_name?: string | null
          enforce_date?: string | null
          created_at?: string | null
          updated_at?: string | null
          submission_date_timestamp?: string | null
          credited_agent_id?: string | null
          transfer_history?: Json | null
          original_agent_id?: string | null
          payment_frequency?: string | null
          entry_month?: string | null
        }
        Relationships: []
      }
      contest_uploads: {
        Row: {
          id: string
          contest_id: string
          data: Json
          uploaded_at: string | null
          uploaded_by: string | null
          file_name: string | null
        }
        Insert: {
          id?: string
          contest_id: string
          data: Json
          uploaded_at?: string | null
          uploaded_by?: string | null
          file_name?: string | null
        }
        Update: {
          id?: string
          contest_id?: string
          data?: Json
          uploaded_at?: string | null
          uploaded_by?: string | null
          file_name?: string | null
        }
        Relationships: []
      }
      current_transfers: {
        Row: {
          agent_code: string | null
          transferred_to: string | null
          effective_date: string | null
          reason: string | null
          transfer_type: string | null
        }
        Insert: {
          agent_code?: string | null
          transferred_to?: string | null
          effective_date?: string | null
          reason?: string | null
          transfer_type?: string | null
        }
        Update: {
          agent_code?: string | null
          transferred_to?: string | null
          effective_date?: string | null
          reason?: string | null
          transfer_type?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          id: string
          email: string | null
          agent_code: string
          full_name: string | null
          rank: string | null
          role: string | null
          introducer_name: string | null
          leader_name: string | null
          status: string | null
          join_date: string | null
          terminated_date: string | null
        }
        Insert: {
          id?: string
          email?: string | null
          agent_code: string
          full_name?: string | null
          rank?: string | null
          role?: string | null
          introducer_name?: string | null
          leader_name?: string | null
          status?: string | null
          join_date?: string | null
          terminated_date?: string | null
        }
        Update: {
          id?: string
          email?: string | null
          agent_code?: string
          full_name?: string | null
          rank?: string | null
          role?: string | null
          introducer_name?: string | null
          leader_name?: string | null
          status?: string | null
          join_date?: string | null
          terminated_date?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          user_id: string
          role: string | null
        }
        Insert: {
          user_id: string
          role?: string | null
        }
        Update: {
          user_id?: string
          role?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_link_agent: {
        Args: { p_agent_code: string; p_user_email: string; p_force?: boolean }
        Returns: { agent_code: string; full_name: string }[]
      }
      admin_profile_emails: {
        Args: Record<PropertyKey, never>
        Returns: { agent_code: string; email: string | null }[]
      }
      admin_unlink_agent: {
        Args: { p_agent_code: string }
        Returns: undefined
      }
      check_agent_signup: {
        Args: { p_agent_code: string; p_email: string }
        Returns: boolean
      }
      get_credited_agent: {
        Args: { p_agent_code: string; p_submission_date: string }
        Returns: string
      }
      is_admin: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      latest_report_upload: {
        Args: Record<PropertyKey, never>
        Returns: { upload_date: string; file_name: string }[]
      }
      link_my_agent_profile: {
        Args: { p_agent_code: string }
        Returns: { agent_code: string; full_name: string }[]
      }
    }
    Enums: {
      [_ in never]: never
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
